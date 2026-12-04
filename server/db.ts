export type Env = { DB: D1Database; DEEPSEEK_API_KEY?: string; DEEPSEEK_MODEL?: string };
export const uid = () => crypto.randomUUID();
export function db(env: Env) {
  return {
    async projects(owner: string) {
      return (
        await env.DB.prepare(
          'SELECT id,title,created_at,updated_at,current_version,lock_until,pinned_at FROM projects WHERE owner=? ORDER BY pinned_at DESC,updated_at DESC'
        )
          .bind(owner)
          .all()
      ).results;
    },
    async owned(id: string, owner: string) {
      return env.DB.prepare('SELECT * FROM projects WHERE id=? AND owner=?').bind(id, owner).first<{
        id: string;
        owner: string;
        title: string;
        current_version: string | null;
        lock_until: number;
        attempts: number;
      }>();
    },
    async detail(id: string, owner: string) {
      const project = await this.owned(id, owner);
      if (!project) {
        return null;
      }
      const [messages, versions, storage] = await Promise.all([
        env.DB.prepare('SELECT * FROM messages WHERE project_id=? ORDER BY created_at,rowid')
          .bind(id)
          .all(),
        env.DB.prepare(
          'SELECT id,prompt,plan,created_at FROM versions WHERE project_id=? ORDER BY created_at DESC,rowid DESC'
        )
          .bind(id)
          .all(),
        env.DB.prepare('SELECT key,value,revision FROM app_storage WHERE project_id=?')
          .bind(id)
          .all<{ key: string; value: string; revision: number }>(),
      ]);
      const current = project.current_version
        ? await env.DB.prepare(
            'SELECT html,files_json,events_json,approved_plan_json FROM versions WHERE id=? AND project_id=?'
          )
            .bind(project.current_version, id)
            .first<{
              html: string;
              files_json: string | null;
              events_json: string | null;
              approved_plan_json: string | null;
            }>()
        : null;
      const visual = project.current_version
        ? await env.DB.prepare(
            'SELECT result_json FROM visual_reviews WHERE version_id=? AND project_id=?'
          )
            .bind(project.current_version, id)
            .first<{ result_json: string }>()
        : null;
      const requirement = await env.DB.prepare(
        'SELECT state_json,phase FROM project_requirements WHERE project_id=?'
      )
        .bind(id)
        .first<{ state_json: string; phase: string }>();
      return {
        ...project,
        owner: undefined,
        messages: messages.results,
        versions: versions.results,
        contract: current?.approved_plan_json ? JSON.parse(current.approved_plan_json) : null,
        requirements: requirement
          ? { ...JSON.parse(requirement.state_json), phase: requirement.phase }
          : null,
        review: visual ? JSON.parse(visual.result_json) : null,
        html: current?.html || '',
        files: current?.files_json ? JSON.parse(current.files_json) : null,
        events: current?.events_json ? JSON.parse(current.events_json) : [],
        storage: Object.fromEntries(storage.results.map((r) => [r.key, JSON.parse(r.value)])),
        storageRevisions: Object.fromEntries(storage.results.map((r) => [r.key, r.revision])),
      };
    },
  };
}
