import { useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "../../hooks/useSession";
import { useQueryClient } from "@tanstack/react-query";
import { useSecretSubmit } from "../../hooks/useSessionMutation";
import { requests } from "../../api/auth";
import { FormButton } from "../../components/form/FormButton";
import { FormStatus } from "../../components/form/FormStatus";
import { PasswordField } from "../../components/form/PasswordField";
import { useSessionEnded } from "../account/sections/useSessionEnded";
import { errorCode, requestErrorText } from "../account/errors";
import { ForeignPollerConfirm } from "../account/ForeignPollerConfirm";
import type { NodePolling } from "./types";
import { useView } from "../account/useView";
import { requestLine } from "../account/requestStatus";
import { StatusDot } from "../account/StatusDot";
import { PollerShownContext } from "./pollerShown";
import { GUEST_PASSWORD_MAX, TELEMETRY_REQUESTS_KEY, useTelemetryRequests } from "../../hooks/useTelemetryRequests";

function ManageLink() {
  const { t } = useTranslation();
  const { open } = useView();
  return (
    <button type="button" onClick={() => open("profile")} className="font-mono text-[11px] text-primary hover:underline">
      {t("nodeDetail.telemetry.manage")}
    </button>
  );
}

// Eager: no chart imports. The panel renders it only for a repeater or room server when signed in and the feature is on.
export function RequestTelemetry({ node }: { node: { id: string; publicKey: string } }) {
  const { user } = useSession();
  // Keyed by account so a typed guest password cannot carry over to another one.
  return <RequestForm key={user?.id ?? ""} node={node} />;
}

function RequestForm({ node }: { node: { id: string; publicKey: string } }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const ended = useSessionEnded();
  const list = useTelemetryRequests();
  const pollerShown = useContext(PollerShownContext);
  const [password, setPassword] = useState("");
  // The password waiting on the foreign-observer question; it lives no longer than the field would.
  const held = useRef<string | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = (pw: string) => { held.current = pw; setAsking(true); };
  const create = useSecretSubmit(({ pw, ack }: { pw: string; ack: boolean }) => (ack ? requests.create(node.id, pw || undefined, true) : requests.create(node.id, pw || undefined)), {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TELEMETRY_REQUESTS_KEY }),
    onError: (err, { pw, ack }) => {
      if (!ack && errorCode(err) === "foreign_poller") ask(pw);
      ended(err);
    },
  });
  const answer = (go: boolean) => {
    const pw = held.current ?? "";
    held.current = null;
    setAsking(false);
    if (go) create.mutate({ pw, ack: true });
    else create.reset();
  };

  if (list.isError && !list.data) return <FormStatus kind="error">{requestErrorText(t, list.error)}</FormStatus>;
  if (!list.data) return null;

  const { limit } = list.data;
  const key = node.publicKey.toLowerCase();
  const existing = list.data.requests.find((r) => r.node.id === node.id || r.node.publicKey.toLowerCase() === key);
  const used = list.data.requests.length;
  const full = used >= limit;

  if (existing) {
    const line = requestLine(t, existing);
    const repeated = existing.status === "active" && existing.poller?.state === "ok" && existing.poller.name === pollerShown;
    return (
      <div data-request-line className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[13px] text-text-normal">
        <StatusDot tone={line.tone} />
        <span>{repeated ? t("nodeDetail.telemetry.yourRequest") : line.text}</span>
        <ManageLink />
      </div>
    );
  }

  if (asking) return <ForeignPollerConfirm onCancel={() => answer(false)} onContinue={() => answer(true)} />;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const pw = password;
        setPassword("");
        // The polling view already loaded by the panel can save the round trip; the server still answers 409 if it changed.
        const polling = queryClient.getQueryData<NodePolling | null>(["node-polling", node.id]);
        if ((polling?.foreign?.length ?? 0) > 0) ask(pw);
        else create.mutate({ pw, ack: false });
      }}
    >
      <PasswordField
        label={t("nodeDetail.telemetry.guestPassword")}
        name="guestPassword"
        autoComplete="off"
        maxLength={GUEST_PASSWORD_MAX}
        value={password}
        onChange={setPassword}
        disabled={create.isPending || full}
      />
      <p className="font-mono text-[11px] text-warn">{t("nodeDetail.telemetry.passwordHint")}</p>
      {full && <FormStatus>{t("nodeDetail.telemetry.limitReached")}</FormStatus>}
      <div className="flex items-center gap-3">
        <FormButton busy={create.isPending} busyLabel={t("nodeDetail.telemetry.requesting")} disabled={full}>
          {t("nodeDetail.telemetry.request")}
        </FormButton>
        <span className="font-mono text-[11px] text-text-muted">{t("nodeDetail.telemetry.usedShort", { used, limit })}</span>
      </div>
      {create.isError && errorCode(create.error) !== "foreign_poller" && <FormStatus kind="error">{requestErrorText(t, create.error)}</FormStatus>}
    </form>
  );
}
