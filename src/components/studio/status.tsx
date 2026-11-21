export function StatusBadge({ status }: { status: string }) {
  return <span className="studio-status" data-status={status}>{status.replaceAll("_", " ")}</span>;
}

export function CannedNotice({ canned }: { canned: boolean }) {
  if (!canned) return null;
  return (
    <p className="studio-canned" role="note">
      <strong>Canned output.</strong> At least one step here returned labelled placeholder content instead of calling a model. It is not real AI output.
    </p>
  );
}
