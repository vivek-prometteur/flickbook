// ADMIN only (guarded by RequireAuth). S3-07 adds movie, theatre and screen forms here.
export function AdminHomePage() {
  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
      <p className="text-muted-foreground">
        Management tools arrive with the catalogue in Sprint 3.
      </p>
    </section>
  );
}
