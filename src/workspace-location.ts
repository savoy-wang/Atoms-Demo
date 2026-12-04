export type WorkspaceLocation = {
  projectId: string | null;
  panel: 'preview' | 'code' | 'history' | 'assets';
  device: 'desktop' | 'mobile';
  mobileTab: 'chat' | 'preview';
};
export function readWorkspaceLocation(search: string): WorkspaceLocation {
  const params = new URLSearchParams(search),
    id = params.get('project'),
    panel = params.get('panel');
  const projectId =
    id && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)
      ? id.toLowerCase()
      : null;
  if (!projectId) {
    return { projectId: null, panel: 'preview', device: 'desktop', mobileTab: 'chat' };
  }
  return {
    projectId,
    panel: ['preview', 'code', 'history', 'assets'].includes(panel || '')
      ? (panel as WorkspaceLocation['panel'])
      : 'preview',
    device: params.get('device') === 'mobile' ? 'mobile' : 'desktop',
    mobileTab: params.get('view') === 'preview' ? 'preview' : 'chat',
  };
}
export function workspaceUrl(href: string, location: WorkspaceLocation) {
  const url = new URL(href);
  for (const key of ['project', 'panel', 'device', 'view']) {
    url.searchParams.delete(key);
  }
  url.hash = '';
  if (location.projectId) {
    url.searchParams.set('project', location.projectId);
    if (location.panel !== 'preview') {
      url.searchParams.set('panel', location.panel);
    }
    if (location.device !== 'desktop') {
      url.searchParams.set('device', location.device);
    }
    if (location.mobileTab !== 'chat') {
      url.searchParams.set('view', location.mobileTab);
    }
  }
  return url.href;
}
