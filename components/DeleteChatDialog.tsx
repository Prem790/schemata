"use client";

import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

/** "Delete this design?" confirmation. Loaded only when a delete is requested, so the chat page doesn't hydrate it. */
export function DeleteChatDialog({ title, guest, onCancel, onConfirm }: { title: string; guest: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this design?</DialogTitle>
          <DialogDescription>
            “{title}” and its diagrams will be deleted{guest ? "" : ", and any share links to it will stop working"}. This can't be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" autoFocus onClick={onConfirm}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
