export async function auditRpc(state, name, args) {
  state.calls.push({ rpc: name, args });
  if (state.fail === name) return { data: null, error: { message: "RPC fault" } };
  if (name === "autoskip_remove_key") {
    if (["autoskip_keys:update", "clan_verifications:update"].includes(state.fail))
      return { data: false, error: {} };
    state.rows.autoskip_keys
      .filter((r) => r.user_id === args.p_user)
      .forEach((r) => Object.assign(r, { user_id: null, is_used: false, activated_at: null }));
    state.rows.clan_verifications
      .filter((r) => r.user_id === args.p_user)
      .forEach((r) =>
        Object.assign(r, { verified: false, api_key: null, verification_code: null }),
      );
  }
  if (name === "autoskip_challenge") {
    if (state.fail === `clan_verifications:${args.p_confirm ? "update" : "upsert"}`)
      return { data: false, error: {} };
    let row = state.rows.clan_verifications.find(
      (r) => r.clan_id === args.p_clan && r.user_id === args.p_user,
    );
    if (
      state.rows.clan_verifications.some(
        (r) => r.clan_id === args.p_clan && r.verified && r.user_id !== args.p_user,
      )
    )
      return { data: false, error: {} };
    if (!args.p_confirm) {
      if (!row) {
        row = { user_id: args.p_user, clan_id: args.p_clan };
        state.rows.clan_verifications.push(row);
      }
      Object.assign(row, {
        leader_id: args.p_leader,
        challenge_key_hash: args.p_hash,
        verification_code: args.p_code,
        verification_expires_at: new Date(Date.now() + 300000).toISOString(),
      });
    } else {
      if (
        !row ||
        row.challenge_key_hash !== args.p_hash ||
        row.verification_code !== args.p_code ||
        row.leader_id !== args.p_leader
      )
        return { data: false, error: {} };
      Object.assign(row, { verified: true, api_key: args.p_api_key, verification_code: null });
    }
  }
  return { data: true, error: null };
}
