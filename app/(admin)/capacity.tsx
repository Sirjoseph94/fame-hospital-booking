import { Redirect } from "expo-router";

/** Old address of Today's sessions, kept for bookmarks and links. */
export default function AdminCapacityRedirect() {
  return <Redirect href="/dashboard" />;
}
