import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api/errors";

export function DeleteConversationDialog({
  title,
  open,
  online,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  title: string;
  open: boolean;
  online: boolean;
  busy: boolean;
  error: Error | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent>
        <DialogTitle>Delete conversation</DialogTitle>
        <DialogDescription>
          Delete &ldquo;{title}&rdquo;? Its questions, answers and ratings are removed. This cannot be undone.
        </DialogDescription>
        {error ? (
          <p role="alert" className="text-sm text-badge-error">
            {error instanceof ApiError ? error.message : "The conversation could not be deleted."}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="dark" busy={busy} disabled={!online} onClick={onConfirm}>
            Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
