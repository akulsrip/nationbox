/** Is the player running their nation (not shadowing it as the opposition leader)? */
export function playerRules(
  s: { opposition: { nationId: string } | null } | null,
  id: string | null,
): boolean {
  return !!id && !(s?.opposition && s.opposition.nationId === id);
}
