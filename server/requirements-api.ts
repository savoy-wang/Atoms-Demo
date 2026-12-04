import { analyzeRequirements, validateApproval, type RequirementState } from './requirements';
import { db, uid, type Env } from './db';
export async function readRequirements(env: Env, id: string): Promise<RequirementState | null> {
  const row = await env.DB.prepare(
    'SELECT state_json,phase FROM project_requirements WHERE project_id=?'
  )
    .bind(id)
    .first<{ state_json: string; phase: RequirementState['phase'] }>();
  return row ? { ...JSON.parse(row.state_json), phase: row.phase } : null;
}
export async function requirementsAction(
  request: Request,
  env: Env,
  id: string,
  owner: string,
  data: any,
  approve: boolean
) {
  const project = await db(env).owned(id, owner);
  if (!project) {
    throw Error('项目不存在');
  }
  if (project.lock_until > Date.now()) {
    throw Error('项目正在处理，请稍后再试');
  }
  const previous = await readRequirements(env, id);
  if (approve) {
    if (!previous) {
      throw Error('请先分析需求');
    }
    validateApproval(previous, data.requirementId, project.current_version);
    const state = { ...previous, phase: 'approved' } as RequirementState;
    const result = await env.DB.prepare(
      "UPDATE project_requirements SET phase='approved',state_json=?,updated_at=? WHERE project_id=? AND id=? AND phase='proposed'"
    )
      .bind(JSON.stringify(state), Date.now(), id, previous.id)
      .run();
    if (!result.meta.changes) {
      throw Error('方案状态已变化，请刷新');
    }
    if (state.proposal?.title) {
      await env.DB.prepare('UPDATE projects SET title=?,updated_at=? WHERE id=? AND title_custom=0')
        .bind(state.proposal.title, Date.now(), id)
        .run();
    }
    return state;
  }
  if (data.requirementId && previous?.id !== data.requirementId) {
    throw Error('问题已更新，请刷新后回答');
  }
  const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : previous?.prompt || '';
  if (prompt.length < 2 || prompt.length > 8000) {
    throw Error('请输入2–8000字需求');
  }
  const answers: Record<string, string> = { ...(data.requirementId ? previous?.answers : {}) };
  if (data.answers) {
    if (!data.requirementId || !previous || previous.phase !== 'clarifying') {
      throw Error('当前没有待回答问题');
    }
    for (const q of previous.questions) {
      const answer = data.answers[q.id];
      if (typeof answer !== 'string' || !answer.trim() || answer.length > 3000) {
        throw Error('请回答所有当前问题');
      }
      answers[q.id] = answer.trim();
    }
  }
  const token = 'requirements-' + uid();
  const locked = await env.DB.prepare(
    'UPDATE projects SET generation_token=?,lock_until=? WHERE id=? AND lock_until<=? AND current_version IS ?'
  )
    .bind(token, Date.now() + 180000, id, Date.now(), project.current_version)
    .run();
  if (!locked.meta.changes) {
    throw Error('正在分析，请勿重复提交');
  }
  try {
    const day = new Date().toISOString().slice(0, 10);
    for (const [key, limit] of [
      [`requirements:global:${day}`, 200],
      [`requirements:${owner}:${day}`, 40],
    ] as const) {
      await env.DB.prepare('INSERT OR IGNORE INTO api_usage(key,count) VALUES(?,0)')
        .bind(key)
        .run();
      const allowed = await env.DB.prepare(
        'UPDATE api_usage SET count=count+1 WHERE key=? AND count<? RETURNING count'
      )
        .bind(key, limit)
        .first();
      if (!allowed) {
        throw Error('今日需求分析额度已用完');
      }
    }
    const analysis = await analyzeRequirements(
      env,
      prompt,
      answers,
      previous,
      !!project.current_version
    );
    const messageId = uid();
    const state: RequirementState = {
      ...analysis,
      id: uid(),
      anchorMessageId: messageId,
      prompt,
      answers,
      baseVersion: project.current_version,
    };
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO project_requirements(project_id,id,base_version,phase,state_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET id=excluded.id,base_version=excluded.base_version,phase=excluded.phase,state_json=excluded.state_json,updated_at=excluded.updated_at'
      ).bind(id, state.id, state.baseVersion, state.phase, JSON.stringify(state), now, now),
      env.DB.prepare(
        'INSERT INTO messages(id,project_id,role,content,created_at) VALUES(?,?,?,?,?)'
      ).bind(
        messageId,
        id,
        data.answers ? 'assistant' : 'user',
        data.answers ? '补充信息已保存，请查看下方更新的问题或方案。' : prompt,
        now
      ),
    ]);
    return state;
  } finally {
    await env.DB.prepare(
      'UPDATE projects SET generation_token=NULL,lock_until=0 WHERE id=? AND generation_token=?'
    )
      .bind(id, token)
      .run();
  }
}
