import { Hono } from "hono";
import { Field } from "../components/field.js";
import { createReceivable, hasCash } from "../lib/cash.js";
import { PublicDescription } from "../components/field.js";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { lendingLoans, loanRequests, members, persons } from "../db/schema/index.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { Layout } from "../components/layout.js";
import { PageHeader } from "../components/page-header.js";
import { formatPeriod } from "./lend.js";
import { t } from "../i18n/index.js";
import { setFlash } from "../lib/flash.js";
import { formatDate } from "../lib/format.js";
import { trimmed } from "../lib/forms.js";
import { checkAvailability, matchCandidates } from "../lib/lending.js";
import { env } from "../env.js";
import { sendMail } from "../lib/mail.js";
import { buildVars } from "../lib/mail-templates.js";
import { loadOrgConfig } from "../lib/org-config.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";

export const loanRequestRoutes = new Hono<{ Variables: Variables }>();
const guard = requireAuth("lending:manage");

type RequestStatus = "open" | "approved" | "rejected";

const STATUS_LABEL: Record<RequestStatus, string> = {
  open: t("lend.status.open"),
  approved: t("lend.status.approved"),
  rejected: t("lend.status.rejected"),
};
const STATUS_BADGE_CLASS: Record<RequestStatus, string> = {
  open: "badge badge-sm badge-warning",
  approved: "badge badge-sm badge-success",
  rejected: "badge badge-sm badge-ghost opacity-60",
};

async function fetchRequests() {
  return db.query.loanRequests.findMany({
    with: { lendingItem: { with: { inventoryItem: true } }, person: true },
  });
}

async function fetchRequest(id: string) {
  return db.query.loanRequests.findFirst({
    where: eq(loanRequests.id, id),
    with: { lendingItem: { with: { inventoryItem: true } }, person: true },
  });
}

function ReadField({ label, value, class: cls }: { label: string; value: string; class?: string }) {
  return (
    <div class={cls}>
      <div class="text-sm opacity-60">{label}</div>
      <div class="font-medium whitespace-pre-wrap">{value || "—"}</div>
    </div>
  );
}

// Alte Listen-URL: Anfragen stehen jetzt in der Verleihliste.
loanRequestRoutes.get("/", guard, (c) => c.redirect("/inventory/lending?status=requested", 301));

// GET /inventory/requests/:id — Detail.
loanRequestRoutes.get("/:id", guard, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const request = await fetchRequest(c.req.param("id"));
  if (!request) return c.notFound();
  const openOthers = (await fetchRequests()).filter(
    (r) =>
      r.id !== request.id &&
      r.status === "open" &&
      r.lendingItem.id === request.lendingItem.id &&
      r.plannedFrom <= request.plannedTo &&
      request.plannedFrom <= r.plannedTo,
  ).length;

  return c.html(
    <Layout title={request.lendingItem.inventoryItem.name} user={user}>
      <PageHeader
        title={
          <>
            {request.lendingItem.inventoryItem.name}{" "}
            <span class={STATUS_BADGE_CLASS[request.status]}>{STATUS_LABEL[request.status]}</span>
          </>
        }
        backHref="/inventory/lending?status=requested"
        returnTo={returnTo}
      />
      <div class="max-w-2xl">
        <PublicDescription html={request.lendingItem.publicDescription} class="mb-4" />
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <ReadField
            label={t("apply.form.firstName")}
            value={`${request.person.firstName} ${request.person.lastName}${request.person.companyName ? ` (${request.person.companyName})` : ""}`}
          />
          <ReadField
            label={t("lend.status.submittedAt")}
            value={formatDate(request.submittedAt.toISOString().slice(0, 10))}
          />
          {request.person.email && (
            <ReadField label={t("apply.form.email")} value={request.person.email} />
          )}
          {request.person.phone && (
            <ReadField label={t("apply.form.phone")} value={request.person.phone} />
          )}
          {request.person.mobile && (
            <ReadField label={t("members.form.mobile")} value={request.person.mobile} />
          )}
          <ReadField
            class="sm:col-span-2"
            label={t("lend.form.summary")}
            value={formatPeriod(request)}
          />
          {request.quantity > 1 && (
            <ReadField label={t("lending.loans.form.quantity")} value={String(request.quantity)} />
          )}
          {openOthers > 0 && (
            <ReadField label={t("lend.requests.otherOpen")} value={String(openOthers)} />
          )}
          <ReadField
            class="sm:col-span-2"
            label={t("lend.form.message")}
            value={request.message ?? ""}
          />
        </div>
        {request.notifiedAt === null && (
          <p class="text-warning text-sm mb-4">{t("lend.requests.notNotified")}</p>
        )}

        {request.status === "open" && (
          <div class="flex items-center gap-2">
            <a
              href={withReturnTo(`/inventory/requests/${request.id}/approve`, returnTo)}
              class="btn btn-primary"
            >
              {t("lend.requests.approve")}
            </a>
            <button
              type="button"
              class="btn btn-outline btn-error"
              onclick="document.getElementById('reject-modal').showModal()"
            >
              {t("lend.requests.reject")}
            </button>
          </div>
        )}
        {request.status === "rejected" && request.rejectedReason && (
          <p class="text-sm opacity-70 mt-2">
            {t("lend.requests.internalReason")}: {request.rejectedReason}
          </p>
        )}
      </div>

      <dialog id="reject-modal" class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg mb-4">{t("lend.requests.reject")}</h3>
          <form
            method="post"
            action={withReturnTo(`/inventory/requests/${request.id}/reject`, returnTo)}
            class="space-y-4"
          >
            <textarea
              name="rejectedReason"
              class="textarea w-full"
              rows={3}
              placeholder={t("lend.requests.internalReason")}
            ></textarea>
            <div class="modal-action">
              <button
                type="button"
                class="btn"
                onclick="document.getElementById('reject-modal').close()"
              >
                {t("common.cancel")}
              </button>
              <button type="submit" class="btn btn-error">
                {t("lend.requests.reject")}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </Layout>,
  );
});

// GET /inventory/requests/:id/approve — Bestätigungsschritt mit Personenkandidaten.
loanRequestRoutes.get("/:id/approve", guard, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const request = await fetchRequest(c.req.param("id"));
  if (!request || request.status !== "open") return c.notFound();

  const [memberPersonIds, borrowerPersonIds] = await Promise.all([
    db.select({ personId: members.personId }).from(members),
    db.select({ personId: lendingLoans.borrowerPersonId }).from(lendingLoans),
  ]);
  const memberIds = new Set(memberPersonIds.map((m) => m.personId));
  const relevantIds = new Set([...memberIds, ...borrowerPersonIds.map((l) => l.personId)]);
  relevantIds.delete(request.person.id);

  const pool =
    relevantIds.size === 0
      ? []
      : (
          await db
            .select({
              id: persons.id,
              firstName: persons.firstName,
              lastName: persons.lastName,
              email: persons.email,
              phone: persons.phone,
              mobile: persons.mobile,
              companyName: persons.companyName,
            })
            .from(persons)
            .where(inArray(persons.id, [...relevantIds]))
        ).map((p) => ({ ...p, isMember: memberIds.has(p.id) }));
  const candidates = matchCandidates(request.person, pool);
  const preselect = candidates.length === 1 && candidates[0].strength === "strong";

  return c.html(
    <Layout title={t("lend.requests.approveTitle")} user={user}>
      <PageHeader
        title={t("lend.requests.approveTitle")}
        backHref={withReturnTo(`/inventory/requests/${request.id}`, returnTo)}
      />
      <form
        method="post"
        action={withReturnTo(`/inventory/requests/${request.id}/approve`, returnTo)}
        class="max-w-xl space-y-4"
      >
        <PublicDescription html={request.lendingItem.publicDescription} />
        <p class="text-sm opacity-70">
          {t("lend.requests.requestedBy", {
            name: `${request.person.firstName} ${request.person.lastName}`,
          })}
        </p>
        {candidates.length > 0 ? (
          <fieldset class="fieldset">
            {candidates.map((cand, i) => {
              const company = cand.companyName === "Privat" ? "privat" : cand.companyName;
              const contact = cand.phone || cand.mobile;
              return (
                <label
                  key={cand.id}
                  class="label cursor-pointer justify-start gap-3 pointer-coarse:min-h-11"
                >
                  <input
                    type="radio"
                    name="personId"
                    value={cand.id}
                    class="radio"
                    required
                    checked={preselect && i === 0}
                  />
                  <span>
                    {cand.firstName} {cand.lastName}
                    {company ? ` · ${company}` : ""}
                    {cand.email ? ` · ${cand.email}` : ""}
                    {contact ? ` · ${contact}` : ""}
                  </span>
                  {cand.isMember && (
                    <span class="badge badge-sm badge-ghost">{t("lend.requests.memberBadge")}</span>
                  )}
                  {cand.strength === "weak" && (
                    <span class="badge badge-sm badge-ghost">{t("lend.requests.weakMatch")}</span>
                  )}
                </label>
              );
            })}
            <label class="label cursor-pointer justify-start gap-3 pointer-coarse:min-h-11">
              <input type="radio" name="personId" value="" class="radio" required />
              <span>{t("lend.requests.createNew")}</span>
            </label>
          </fieldset>
        ) : (
          <p class="text-sm opacity-70">{t("lend.requests.createNew")}</p>
        )}
        {hasCash(user.permissions, "lending") && (
          <fieldset class="fieldset p-0 gap-3">
            <legend class="fieldset-legend">{t("cash.loan.title")}</legend>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t("cash.loan.rent")}>
                <input
                  type="text"
                  inputmode="decimal"
                  name="rent"
                  class="input w-full"
                  placeholder={t("cash.loan.rent")}
                />
              </Field>
              <Field label={t("cash.loan.deposit")}>
                <input
                  type="text"
                  inputmode="decimal"
                  name="deposit"
                  class="input w-full"
                  placeholder={t("cash.loan.deposit")}
                />
              </Field>
            </div>
          </fieldset>
        )}
        <button type="submit" class="btn btn-primary">
          {t("lend.requests.confirmApprove")}
        </button>
      </form>
    </Layout>,
  );
});

async function notifyDecision(
  request: NonNullable<Awaited<ReturnType<typeof fetchRequest>>>,
  approved: boolean,
) {
  const config = await loadOrgConfig();
  const contact = request.person.email ?? request.person.phone;
  if (!request.person.email) return { notified: false, contact };
  const key = approved ? "lend-approved" : "lend-rejected";
  const { firstName, lastName } = request.person;
  const vars = buildVars(
    key,
    {
      itemName: request.lendingItem.inventoryItem.name,
      statusUrl: `${env.OIDC_APP_URL}/lend/status/${request.statusToken}`,
      orgContactEmail: config.orgContactEmail,
    },
    [{ firstName, lastName, email: request.person.email }],
  );
  const result = await sendMail({ key, to: request.person.email, vars });
  return { notified: result.sent, contact };
}

// POST /inventory/requests/:id/approve — Transaktion: Person (falls neu) + lending_loans.
loanRequestRoutes.post("/:id/approve", guard, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const request = await fetchRequest(c.req.param("id"));
  if (!request || request.status !== "open") return c.notFound();

  const body = await c.req.parseBody();
  const chosenPersonId = trimmed(body, "personId");

  const item = request.lendingItem;
  const stock = item.inventoryItem.quantity - item.inventoryItem.retiredQuantity;
  const existingLoans = await db.query.lendingLoans.findMany({
    where: eq(lendingLoans.lendingItemId, item.id),
  });
  const availability = checkAvailability(
    { individualTracking: item.individualTracking, stock },
    existingLoans,
    {
      plannedFrom: request.plannedFrom,
      plannedTo: request.plannedTo,
      plannedFromTime: request.plannedFromTime,
      plannedToTime: request.plannedToTime,
      pickedUpAt: null,
      returnedAt: null,
      quantity: request.quantity,
    },
  );
  if (availability.conflict) {
    setFlash(c, t("lending.loans.error.conflict"), "error");
    return c.redirect(withReturnTo(`/inventory/requests/${request.id}`, returnTo));
  }

  const money = (k: string) => Number(trimmed(body, k).replace(",", ".")) || 0;
  const payment = hasCash(user.permissions, "lending")
    ? { rent: money("rent"), deposit: money("deposit") }
    : null;
  if (payment && (payment.rent < 0 || payment.deposit < 0)) {
    setFlash(c, t("cash.error.invalidAmount"), "error");
    return c.redirect(withReturnTo(`/inventory/requests/${request.id}/approve`, returnTo));
  }

  await db.transaction(async (tx) => {
    const personId =
      chosenPersonId ||
      (
        await tx
          .insert(persons)
          .values({
            firstName: request.person.firstName,
            lastName: request.person.lastName,
            email: request.person.email,
            phone: request.person.phone,
            companyName: request.person.companyName,
          })
          .returning({ id: persons.id })
      )[0].id;

    const [loan] = await tx
      .insert(lendingLoans)
      .values({
        lendingItemId: item.id,
        quantity: request.quantity,
        borrowerPersonId: personId,
        plannedFrom: request.plannedFrom,
        plannedTo: request.plannedTo,
        plannedFromTime: request.plannedFromTime,
        plannedToTime: request.plannedToTime,
      })
      .returning({ id: lendingLoans.id });

    // Forderung in derselben Transaktion; fehlt das Recht oder ist kein Betrag gesetzt, entsteht nichts.
    if (payment) await createReceivable(loan.id, payment, { userId: user.id }, tx);

    await tx
      .update(loanRequests)
      .set({
        status: "approved",
        loanId: loan.id,
        reviewedAt: new Date(),
        reviewedBy: user.id,
      })
      .where(eq(loanRequests.id, request.id));
  });

  const { notified, contact } = await notifyDecision(request, true);
  await db
    .update(loanRequests)
    .set({ notifiedAt: notified ? new Date() : null })
    .where(eq(loanRequests.id, request.id));
  setFlash(
    c,
    notified
      ? t("lend.requests.flash.approved")
      : t("lend.requests.flash.approvedNoMail", { contact: contact ?? "" }),
    notified ? "success" : "error",
  );
  return c.redirect(withReturnTo(`/inventory/requests/${request.id}`, returnTo));
});

// POST /inventory/requests/:id/reject — kein Verleih, Grund bleibt intern.
loanRequestRoutes.post("/:id/reject", guard, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const request = await fetchRequest(c.req.param("id"));
  if (!request || request.status !== "open") return c.notFound();

  const body = await c.req.parseBody();
  const rejectedReason = trimmed(body, "rejectedReason") || null;

  await db
    .update(loanRequests)
    .set({
      status: "rejected",
      rejectedReason,
      reviewedAt: new Date(),
      reviewedBy: user.id,
    })
    .where(eq(loanRequests.id, request.id));

  const { notified, contact } = await notifyDecision(request, false);
  await db
    .update(loanRequests)
    .set({ notifiedAt: notified ? new Date() : null })
    .where(eq(loanRequests.id, request.id));
  setFlash(
    c,
    notified
      ? t("lend.requests.flash.rejected")
      : t("lend.requests.flash.rejectedNoMail", { contact: contact ?? "" }),
    notified ? "success" : "error",
  );
  return c.redirect(withReturnTo(`/inventory/requests/${request.id}`, returnTo));
});
