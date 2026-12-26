// Google is the only sign-in.
export const createStandaloneMicrosoftDrive=()=>null;
export const combineWebCloud=(provider,google)=>google?.available?google.adapter:Object.freeze({listConnections:()=>provider.listConnections()});
