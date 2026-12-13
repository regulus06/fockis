import { useState } from "react";
import { Gift } from "lucide-react";

import { getUserId } from "../../utils/auth";
import SendGiftDialog from "./SendGiftDialog";
import { clearGiftCache, useCanGift } from "./useCanGift";
import "./gc.scss";

/** "Send Gift" on a profile: shown only when the person accepts profile gifts and you're eligible. */
export default function ProfileGiftButton({ userId, name, photo }: { userId: string; name: string; photo?: string }) {
  const [open, setOpen] = useState(false);
  const me = String(getUserId() ?? "");
  const can = useCanGift(userId && userId !== me ? { recipientId: userId, feature: "profile" } : null);
  if (!can) return null;
  return (
    <>
      <button type="button" className="gc-btn gc-btn--outline gc-profile-gift" onClick={() => setOpen(true)}>
        <Gift size={16} aria-hidden="true" /> Send Gift
      </button>
      <SendGiftDialog open={open} onClose={() => setOpen(false)} target={{ recipientId: userId, feature: "profile" }} recipient={{ id: userId, name, photo }} onSent={() => clearGiftCache()} />
    </>
  );
}
