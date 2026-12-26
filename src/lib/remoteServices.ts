import type { RemoteDesktopSettings } from "./api";

export type RemoteService = { protocol:"rdp"|"vnc"; port:number };
export type RemoteServiceKey = `${RemoteService["protocol"]}:${number}`;
export type RemoteServiceResults = Partial<Record<RemoteServiceKey,boolean>>;
export const serviceKey = (service:RemoteService): RemoteServiceKey => `${service.protocol}:${service.port}`;

export function remoteServiceCandidates(settings?: RemoteDesktopSettings|null): RemoteService[] {
  const rdp = [...new Set([settings?.rdp?.port ?? 3389,3389,3390])];
  const services: RemoteService[] = [
    ...rdp.map(port=>({protocol:"rdp" as const,port})),
    {protocol:"vnc",port:settings?.vnc?.port ?? 5900},
  ];
  return services.filter(s=>Number.isInteger(s.port)&&s.port>0&&s.port<=65535);
}

export function availableRemoteServices(settings?:RemoteDesktopSettings|null, results?:RemoteServiceResults):RemoteService[] {
  return remoteServiceCandidates(settings).filter(service=>results?.[serviceKey(service)]===true);
}
