/**
 * The public Blob store (avatars and Portal icons), linked to the project with
 * the AVATARS_BLOB prefix. It authenticates with the deployment's Vercel OIDC
 * token plus its store id; a read-write token also works.
 */
export function publicBlobAuth(): { storeId: string } | { token: string } | null {
  const storeId = process.env.AVATARS_BLOB_STORE_ID
  const token = process.env.AVATARS_BLOB_READ_WRITE_TOKEN
  return storeId ? { storeId } : token ? { token } : null
}
