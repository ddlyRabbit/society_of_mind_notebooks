// PUBLIC key only. Release configuration must pin the verified ES256 public
// JWK that corresponds to the server's private lease signing key. Until then,
// no offline grant is accepted, and the optional rollout is disabled.
export const membershipLeasePublicJwk=null;
export const membershipRequired=false;
