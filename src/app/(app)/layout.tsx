import Nav from "@/components/Nav";
import { getActionNeededCount } from "@/lib/queries/actionNeeded";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Fail soft: if the count query throws (e.g. notes table missing), the badge
  // just renders zero. Page must still load.
  let actionCount = 0;
  try {
    actionCount = await getActionNeededCount();
  } catch (err) {
    console.warn("[layout] action count failed:", err);
  }
  return (
    <div style={{ minHeight: "100vh" }}>
      <Nav email="" actionCount={actionCount} />
      <main style={{ padding: "24px 32px", maxWidth: 1600, margin: "0 auto" }}>
        {children}
      </main>
    </div>
  );
}
