"use client";
import { useState } from "react";
import type { Candidate, Role } from "@/lib/types";
import RoleUrgencyHeader from "./RoleUrgencyHeader";
import SourcesDonut from "./SourcesDonut";
import InboxTable from "./InboxTable";

// Owns the cross-component state on the inbox page: the active source bucket
// is shared between the donut (clicking a slice sets it) and the table
// (filters rows to that bucket). Lives in a client component so the page
// itself can stay a server component.
export default function InboxBoard({
  candidates,
  roles,
}: {
  candidates: Candidate[];
  roles: Role[];
}) {
  const [activeBucket, setActiveBucket] = useState<string | null>(null);

  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) minmax(360px, 0.9fr)",
          gap: 16,
          marginBottom: 20,
          alignItems: "start",
        }}
        className="inbox-board-grid"
      >
        <RoleUrgencyHeader roles={roles} candidates={candidates} />
        <SourcesDonut
          candidates={candidates}
          roles={roles}
          activeBucket={activeBucket}
          onSelectBucket={setActiveBucket}
        />
      </div>

      <InboxTable
        candidates={candidates}
        roles={roles}
        bucketFilter={activeBucket}
        onClearBucketFilter={() => setActiveBucket(null)}
      />
    </>
  );
}
