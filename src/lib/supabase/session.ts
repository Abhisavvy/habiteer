import { supabase } from "./client";

/**
 * The signed-in user's id, read from the stored session. Asking the auth
 * server instead made a network round trip before every insert or update (review
 * batch 5). The server still checks every row against auth.uid() through
 * RLS, so nothing trusts this id beyond the request it labels.
 */
export async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error("Not signed in");
  return id;
}
