// Keep this policy aligned with the published firestore.rules; client
// checks are not authorization. The published rules treat the owner
// email as admin without requiring email verification, so the owner
// signing in with email and password (unverified until he confirms the
// address) is allowed here too. Membership in the admins collection
// still requires a verified email. The owner's password account must
// be created in the Firebase console before this is published, so the
// owner email cannot be registered by anyone else.
type Identity = { email: string | null; emailVerified: boolean } | null;
const OWNER_EMAIL = 'carroceriaypinturanogales@gmail.com';

export function isOwner(user: Identity): boolean {
  return user?.email === OWNER_EMAIL;
}

export function canUseAdministration(user: Identity, hasMembership: boolean): boolean {
  return isOwner(user) || (!!user?.emailVerified && hasMembership);
}
