import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2, Clock3, Copy, Images, MapPin, MessageCircle, ShieldCheck, UsersRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { EventGallery } from "@/components/event-gallery";
import { Button } from "@/components/ui/button";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { supabase } from "@/integrations/supabase/client";
import { money } from "@/lib/catalog";
import { type EventRow, categoryLabel, formatDateTime, formatEventDays, formatEventHours, hasEnded, isRegistrationOpen, useEvent, useSpotsTaken } from "@/lib/data";
import { pageText, usePageContent } from "@/lib/pages";
import { generatePixPayload } from "@/utils/pixGenerator";
import hero from "@/assets/semana-juridica.jpg";

type EventWithPrice = EventRow & { price?: number | null };

const searchSchema = z.object({ aba: z.enum(["fotos"]).optional().catch(undefined) });

export const Route = createFileRoute("/eventos/$slug")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Evento — Sistema Têmis" },
      { name: "description", content: "Inscrição em evento do DA de Direito." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: EventPage,
});

function EventPage() {
  const { slug } = Route.useParams();
  const { aba } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, isLoading } = useEvent(slug);
  const { data: taken } = useSpotsTaken(data?.event.id);
  const { data: pages } = usePageContent();

  if (isLoading) return <div className="app-container py-10"><div className="aspect-[16/9] w-full animate-pulse rounded-xl bg-muted" /></div>;
  if (!data) return <div className="app-container grid min-h-[60vh] place-items-center py-10 text-center"><div><h1 className="text-2xl font-bold">Evento não encontrado</h1><p className="mt-2 text-muted-foreground">Ele pode ter sido removido ou ainda não foi publicado.</p><Button asChild className="mt-6"><Link to="/eventos">Ver todos os eventos</Link></Button></div></div>;

  const event = data.event as EventWithPrice;
  const schedule = data.schedule;
  const price = Number(event.price ?? 0);
  const remaining = event.capacity != null && taken != null ? Math.max(event.capacity - taken, 0) : null;
  const tab = aba === "fotos" ? "fotos" : "sobre";
  const choose = (next: "sobre" | "fotos") => navigate({ search: next === "fotos" ? { aba: "fotos" } : {}, replace: true });

  return (
    <div className="app-container py-5 sm:py-10">
      <img src={event.image_url || pageText(pages, "fallback_image") || hero} alt={event.title} width={1600} height={912} className="aspect-[16/9] w-full rounded-xl object-cover" />
      <span className="mt-6 block text-sm font-bold uppercase text-gold">
        {categoryLabel(event.category)} · {price > 0 ? `Taxa: ${money(price)}` : "Gratuito"}
      </span>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{event.title}</h1>
      <div className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
        <Info icon={CalendarDays} text={formatEventDays(event)} />
        <Info icon={Clock3} text={formatEventHours(event)} />
        {event.location && <Info icon={MapPin} text={event.location} />}
      </div>
      <div className="mt-6 flex gap-2" role="tablist" aria-label="Conteúdo do evento">
        {(["sobre", "fotos"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => choose(id)}
            className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-bold ${
              tab === id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground"
            }`}
          >
            {id === "fotos" && <Images size={16} />}
            {id === "sobre" ? "Sobre" : "Fotos"}
          </button>
        ))}
      </div>
      {tab === "fotos" ? (
        <EventGallery eventId={event.id} title={event.title} />
      ) : (
        <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div>
            {(event.description || event.summary) && (
              <>
                <h2 className="text-xl font-bold">Sobre o evento</h2>
                <p className="mt-3 whitespace-pre-line leading-7 text-muted-foreground">{event.description || event.summary}</p>
              </>
            )}
            {schedule.length > 0 && (
              <>
                <h2 className="mt-7 text-xl font-bold">Programação</h2>
                <div className="mt-3 space-y-3">
                  {schedule.map((s) => (
                    <div key={s.id} className="rounded-lg border border-border bg-card p-4 font-semibold">
                      {s.label}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          <aside className="h-fit rounded-xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24">
            <RegistrationPanel event={event} remaining={remaining} />
          </aside>
        </div>
      )}
    </div>
  );
}

type Result = { status: "ok" | "duplicate" | "full" | "closed" | "not_found" | "invalid" };

const errorText: Record<Exclude<Result["status"], "ok">, string> = {
  duplicate: "Já existe uma inscrição neste evento com esse e-mail ou RA.",
  full: "As vagas deste evento acabaram.",
  closed: "As inscrições para este evento estão encerradas.",
  not_found: "Evento não encontrado.",
  invalid: "Confira os dados: nome completo, e-mail válido e RA.",
};

const input = "h-12 rounded-lg border border-input bg-background px-3 font-normal outline-none focus:ring-2 focus:ring-ring";

function RegistrationPanel({ event, remaining }: { event: EventWithPrice; remaining: number | null }) {
  const queryClient = useQueryClient();
  const { settings } = useSiteSettings();
  const [form, setForm] = useState({ name: "", email: "", ra: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const price = Number(event.price ?? 0);
  const isPaidEvent = price > 0;
  const pixKey = settings.pix_key || "00.000.000/0001-00";
  const pixBeneficiary = settings.pix_beneficiary || "Diretório Acadêmico de Direito";
  const waDigits = (settings.whatsapp_number ?? "").replace(/\D/g, "");

  if (done) {
    const pixPayload = isPaidEvent ? generatePixPayload({ pixKey, beneficiary: pixBeneficiary, amount: price }) : "";
    const waMsg = encodeURIComponent(
      `Olá, Diretório Acadêmico! Acabei de me inscrever no evento *${event.title}* (${money(price)}) em nome de *${form.name.trim()}* (RA: ${form.ra.trim()}). Segue meu comprovante de pagamento:`
    );

    return (
      <div className="text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-success-soft text-success">
          <CheckCircle2 size={34} />
        </span>
        <h2 className="mt-4 text-xl font-bold">{isPaidEvent ? "Pré-inscrição registrada!" : "Inscrição confirmada!"}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          <strong className="text-foreground">{form.name}</strong>,{" "}
          {isPaidEvent
            ? `realize o PIX de ${money(price)} abaixo e envie o comprovante para a diretoria validar sua vaga.`
            : "sua inscrição foi registrada. A presença será marcada pela organização no dia do evento."}
        </p>

        {isPaidEvent && (
          <div className="mt-4 rounded-xl border border-gold/40 bg-muted/50 p-4 text-center">
            <div className="mx-auto inline-block rounded-lg bg-white p-2.5 shadow-xs">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=4&data=${encodeURIComponent(pixPayload)}`}
                alt="QR Code PIX do Evento"
                width={150}
                height={150}
                className="size-36 rounded"
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Chave: <span className="font-mono font-bold text-foreground">{pixKey}</span>
            </p>
            <div className="mt-3 grid gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard?.writeText(pixPayload).catch(() => undefined);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                <Copy size={14} /> {copied ? "PIX Copiado!" : "Copiar PIX Copia e Cola"}
              </Button>
              {waDigits && (
                <Button asChild size="sm">
                  <a href={`https://wa.me/${waDigits}?text=${waMsg}`} target="_blank" rel="noreferrer">
                    <MessageCircle size={14} /> Enviar comprovante no WhatsApp
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}

        {emailSent && (
          <p className="mt-3 text-xs text-muted-foreground">
            Enviamos a confirmação para <strong className="text-foreground">{form.email}</strong>.
          </p>
        )}
      </div>
    );
  }

  if (hasEnded(event))
    return (
      <div className="text-center">
        <h2 className="text-lg font-bold">Evento encerrado</h2>
        <p className="mt-2 text-sm text-muted-foreground">Obrigado a todos que participaram!</p>
      </div>
    );
  if (!isRegistrationOpen(event))
    return (
      <div className="text-center">
        <h2 className="text-lg font-bold">Inscrições encerradas</h2>
        <p className="mt-2 text-sm text-muted-foreground">Este evento não está recebendo novas inscrições.</p>
      </div>
    );
  if (remaining === 0)
    return (
      <div className="text-center">
        <h2 className="text-lg font-bold">Vagas esgotadas</h2>
        <p className="mt-2 text-sm text-muted-foreground">Todas as vagas deste evento já foram preenchidas.</p>
      </div>
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { data, error: rpcError } = await supabase.rpc("register_for_event", {
      _event_id: event.id,
      _full_name: form.name,
      _email: form.email,
      _ra: form.ra,
      _website: form.website,
    });
    setBusy(false);
    const result = data as Result | null;
    if (rpcError || !result) return setError("Não foi possível concluir a inscrição. Tente novamente.");
    if (result.status === "ok") {
      if (isPaidEvent) {
        await supabase
          .from("registrations")
          .update({ payment_status: "pendente" } as any)
          .eq("event_id", event.id)
          .eq("email", form.email.trim().toLowerCase());
      }
      setDone(true);
      queryClient.invalidateQueries({ queryKey: ["events", "spots", event.id] });
      queryClient.invalidateQueries({ queryKey: ["admin", "registrations", event.id] });
      supabase.functions
        .invoke("event-emails", { body: { type: "confirmation", event_id: event.id, email: form.email } })
        .then(({ data: res }) => setEmailSent(Boolean(res?.sent)))
        .catch(() => undefined);
      return;
    }
    setError(errorText[result.status]);
  };

  return (
    <form onSubmit={submit}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Faça sua inscrição</h2>
        <span className="rounded-full bg-navy-soft px-2.5 py-0.5 text-xs font-extrabold text-primary">
          {isPaidEvent ? money(price) : "Gratuito"}
        </span>
      </div>
      <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        <UsersRound size={14} />
        {remaining != null ? `${remaining} vaga${remaining === 1 ? "" : "s"} restante${remaining === 1 ? "" : "s"}` : "Inscrição online"}
      </p>
      {event.registration_closes_at && (
        <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <Clock3 size={14} />
          Inscrições até {formatDateTime(event.registration_closes_at).replace(" ", " às ")}
        </p>
      )}
      <div className="mt-4 grid gap-3">
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Deixe este campo em branco
            <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} name="website" />
          </label>
        </div>
        <label className="grid gap-1.5 text-sm font-bold">
          Nome completo
          <input required minLength={3} maxLength={120} value={form.name} onChange={set("name")} placeholder="Seu nome" autoComplete="name" className={input} />
        </label>
        <label className="grid gap-1.5 text-sm font-bold">
          E-mail
          <input required type="email" maxLength={160} value={form.email} onChange={set("email")} placeholder="voce@exemplo.com" autoComplete="email" className={input} />
        </label>
        <label className="grid gap-1.5 text-sm font-bold">
          Número do RA
          <input required maxLength={30} value={form.ra} onChange={set("ra")} placeholder="202600000" className={input} />
        </label>
      </div>
      {error && <p className="mt-3 rounded-lg bg-destructive/10 p-3 text-xs font-bold text-destructive">{error}</p>}
      <Button size="lg" className="mt-4 w-full" type="submit" disabled={busy}>
        {busy ? "Enviando..." : isPaidEvent ? `Inscrever-se · ${money(price)}` : "Realizar Inscrição"}
      </Button>
      <p className="mt-3 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck size={15} /> {isPaidEvent ? "Pagamento via PIX com validação do DA" : "Gratuita e com confirmação imediata"}
      </p>
    </form>
  );
}

function Info({ icon: Icon, text }: { icon: typeof CalendarDays; text: string }) {
  return (
    <span className="flex items-center gap-2 font-semibold">
      <Icon size={19} className="text-gold" />
      {text}
    </span>
  );
}