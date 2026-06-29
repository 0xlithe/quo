import { useEffect, useRef, useState } from "react";

import { motion } from "framer-motion";

import { RotateCw, Trash2, MoreVertical, UserPen } from "lucide-react";

import { Dot, StatusSelect } from "./status";

import { LaneBadge, LaneSelect } from "./lanes";

import { AccountEditModal } from "./AccountEditModal";

import { CustomStatusLine } from "./CustomStatusLine";

import { cn } from "../lib/utils";

import type { Account, Lane, StatusValue } from "../global";



const STATE_COLOR: Record<Account["state"], string> = {

  online: "var(--color-online)",

  connecting: "var(--color-idle)",

  offline: "var(--color-offline)",

};



export function AccountRow({

  account,

  lanes,

  refreshKey = 0,

  onCaptchaRequired,

}: {

  account: Account;

  lanes: Lane[];

  refreshKey?: number;

  onCaptchaRequired?: (checkpointId?: string) => void;

}) {

  const [spinning, setSpinning] = useState(false);

  const [removing, setRemoving] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);

  const [editOpen, setEditOpen] = useState(false);

  const [statusBusy, setStatusBusy] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);



  const isInvalid = account.tokenStatus === "invalid" || account.health === "invalid";



  useEffect(() => {

    if (!menuOpen) return;

    const onPointer = (e: MouseEvent) => {

      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);

    };

    window.addEventListener("mousedown", onPointer);

    return () => window.removeEventListener("mousedown", onPointer);

  }, [menuOpen]);



  const reconnect = () => {

    setSpinning(true);

    window.statusAPI.reconnectAccount(account.id);

    setTimeout(() => setSpinning(false), 800);

  };



  const changeStatus = async (status: StatusValue) => {

    if (isInvalid) return;

    setStatusBusy(true);

    const res = await window.statusAPI.updateAccountStudioStatus({ accountId: account.id, status });

    setStatusBusy(false);

    if (res.ok) return;

    if (res.checkpointId) {

      onCaptchaRequired?.(res.checkpointId);

      return;

    }

    window.alert(res.error || "Could not update status.");

  };



  const remove = async () => {

    if (

      !window.confirm(

        `Remove "${account.label}" from QuO? This disconnects the account and deletes it from saved settings.`

      )

    ) {

      return;

    }

    setRemoving(true);

    try {

      const res = await window.statusAPI.removeAccount(account.id);

      if (!res?.ok) {

        window.alert(res?.error || "Could not remove account.");

      }

    } finally {

      setRemoving(false);

    }

  };



  return (

    <>

      <motion.div

        layout

        initial={{ opacity: 0, y: -6 }}

        animate={{ opacity: 1, y: 0 }}

        exit={{ opacity: 0, y: 6 }}

        transition={{ type: "spring", stiffness: 420, damping: 34 }}

        className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3.5 py-2.5 transition-colors hover:border-border-strong"

      >

        <div className="relative shrink-0">

          {account.avatarUrl ? (

            <img

              src={account.avatarUrl}

              alt=""

              className="size-8 rounded-full bg-elevated object-cover"

              referrerPolicy="no-referrer"

            />

          ) : (

            <div className="flex size-8 items-center justify-center rounded-full bg-elevated text-[11px] font-semibold text-muted">

              {(account.label || "?").slice(0, 1).toUpperCase()}

            </div>

          )}

          <span className="absolute -bottom-0.5 -right-0.5">

            <Dot

              color={STATE_COLOR[account.state] ?? "var(--color-offline)"}

              pulse={account.state === "connecting"}

            />

          </span>

        </div>



        <div className="min-w-0 flex-1">

          <div className="flex items-center gap-2">

            <div className="truncate font-display text-[13.5px] font-semibold leading-tight text-fg">

              {account.label}

            </div>

            <LaneBadge lane={account.lane || "general"} lanes={lanes} />

            {isInvalid && (

              <span className="rounded-full border border-dnd/40 bg-dnd/10 px-1.5 py-0.5 text-[9px] font-semibold text-dnd">

                Invalid token

              </span>

            )}

            {!isInvalid && account.health === "degraded" && account.state !== "online" && (

              <span className="rounded-full border border-idle/40 bg-idle/10 px-1.5 py-0.5 text-[9px] font-semibold text-idle">

                Offline

              </span>

            )}

          </div>

          <div

            className={cn(

              "truncate text-[11.5px] leading-tight",

              account.custom || account.customEmoji ? "text-muted" : "italic text-faint"

            )}

          >

            {isInvalid ? (

              "Token rejected — reconnect after updating or remove this account"

            ) : account.custom || account.customEmoji ? (

              <CustomStatusLine text={account.custom} emojiName={account.customEmoji} />

            ) : account.username ? (

              `@${account.username}`

            ) : (

              "no custom status"

            )}

          </div>

        </div>



        <LaneSelect

          value={account.lane || "general"}

          lanes={lanes}

          onChange={(lane) => window.statusAPI.setAccountLane(account.id, lane)}

          className="w-[118px]"

        />



        <StatusSelect

          value={

            account.status === "online" ||

            account.status === "idle" ||

            account.status === "dnd" ||

            account.status === "invisible"

              ? account.status

              : undefined

          }

          disabled={isInvalid || statusBusy}

          onChange={changeStatus}

        />



        <div ref={menuRef} className="relative">

          <motion.button

            whileTap={{ scale: 0.92 }}

            onClick={() => setMenuOpen((o) => !o)}

            title="Account options"

            className="flex size-8 items-center justify-center rounded-md border border-border bg-elevated text-muted transition-colors hover:border-border-strong hover:text-fg"

          >

            <MoreVertical className="size-3.5" />

          </motion.button>

          {menuOpen && (

            <div className="absolute right-0 top-full z-30 mt-1 min-w-[148px] overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-xl">

              <button

                type="button"

                disabled={isInvalid}

                onClick={() => {

                  setMenuOpen(false);

                  setEditOpen(true);

                }}

                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-fg transition-colors hover:bg-elevated disabled:opacity-50"

              >

                <UserPen className="size-3.5 text-muted" />

                Edit account

              </button>

              <button

                type="button"

                onClick={() => {

                  setMenuOpen(false);

                  reconnect();

                }}

                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-fg transition-colors hover:bg-elevated"

              >

                <RotateCw className="size-3.5 text-muted" />

                Reconnect

              </button>

              <button

                type="button"

                onClick={() => {

                  setMenuOpen(false);

                  remove();

                }}

                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-dnd transition-colors hover:bg-dnd/10"

              >

                <Trash2 className="size-3.5" />

                Remove

              </button>

            </div>

          )}

        </div>

      </motion.div>



      <AccountEditModal

        open={editOpen}

        account={account}

        refreshKey={refreshKey}

        onClose={() => setEditOpen(false)}

        onCaptchaRequired={onCaptchaRequired}

      />

    </>

  );

}


