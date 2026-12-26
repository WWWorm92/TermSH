import { test,expect } from "bun:test";
import { availableRemoteServices,remoteServiceCandidates } from "./remoteServices";
test("no actions before verification or for unavailable endpoints",()=>{
  expect(availableRemoteServices()).toEqual([]);
  expect(availableRemoteServices(undefined,{"rdp:3389":false,"rdp:3390":true,"vnc:5900":false})).toEqual([{protocol:"rdp",port:3390}]);
});
test("default and saved RDP ports are deduplicated and custom VNC is selected",()=>{
  const settings={rdp:{port:3390,username:"user"},vnc:{port:5901,username:""}};
  expect(remoteServiceCandidates(settings)).toEqual([{protocol:"rdp",port:3390},{protocol:"rdp",port:3389},{protocol:"vnc",port:5901}]);
});
test("protocol identity is separate even when ports overlap",()=>{
  const settings={rdp:{port:5900,username:"user"},vnc:{port:5900,username:""}};
  expect(availableRemoteServices(settings,{"rdp:5900":false,"vnc:5900":true})).toEqual([{protocol:"vnc",port:5900}]);
});
