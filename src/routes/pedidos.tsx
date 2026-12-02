import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Clock, Copy, MessageCircle, PackageCheck, Search, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/lib/auth";
import { money } from "@/lib/catalog";
import { formatDateTime } from "@/lib/data";
import { type OrderStatus, orderStatusBadge, orderStatusLabel } from "@/lib/orders";
import { generatePixPayload } from "@/utils/pixGenerator";

const searchSchema = z.object({
  codigo: z.string().optional().catch(undefined),
  email: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/pedidos")({
  validateSearch: (search) => searchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Meus Pedidos — Sistema Têmis" },
      { name: "description", content: "Acompanhe o status do seu pedido e a liberação para retirada na sede do DA." },
    ],
  }),
  component: MyOrdersPage,
});

type OrderWithItems = {
  id: string;
  code: string;
  full_name: string;
  email: string;
  status: OrderStatus;
  total: number;
  payment_method: string;
  created_at: string;
  order_items: { id: string; product_name: string; size: string | null; quantity: number; unit_price: number }[];
};

const stepOrder: OrderStatus[] = ["aguardando_pagamento", "pago", "aguardando_retirada", "entregue"];

export function MyOrdersPage() {
  const { codigo, email: emailParam } = Route.useSearch();
  const { data: userData } = useCurrentUser();
  const { settings } = useSiteSettings();

  const [queryText, setQueryText] = useState(codigo || emailParam || "");
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const searchOrders = async (termRaw: string) => {
    const term = termRaw.trim();
    if (!term) return;
    setLoading(true);
    setSearched(true);

    const isCode = /^da-\d+/i.test(term);
    let req = supabase
      .from("orders")
      .select("id, code, full_name, email, status, total, payment_method, created_at, order_items(id, product_name, size, quantity, unit_price)")
      .order("created_at", { ascending: false });

    if (isCode) {
      req = req.ilike("code", term);
    } else {
      req = req.ilike("email", term.toLowerCase());
    }

    const { data } = await req;
    setOrders((data as OrderWithItems[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    const initial = codigo || emailParam || userData?.user?.email || "";
    if (initial && !searched) {
      setQueryText(initial);
      searchOrders(initial);
    }
  }, [codigo, emailParam, userData?.user?.email]);

  const waDigits = (settings.whatsapp_number ?? "").replace(/\D/g, "");
  const pixKey = settings.pix_key || "00.000.000/0001-00";
  const pixBeneficiary = settings.pix_beneficiary || "Diretório Acadêmico de Direito";

  return (
    <div className="app-container py-8 sm:py-12">
      <div className="max-w-2xl">
        <p className="text-sm font-bold uppercase text-gold">Acompanhamento de compras</p>
        <h1 className="mt-1 text-3xl font-bold">Meus Pedidos</h1>
        <p className="mt-2 text-muted-foreground">
          Consulte pelo protocolo do pedido (ex.: <span className="font-mono font-bold text-foreground">DA-123456</span>) ou pelo e-mail usado na compra para acompanhar a confirmação do pagamento e a liberação para retirada.
        </p>
      </div>

      {/* Formulário de Busca */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          searchOrders(queryText);
        }}
        className="mt-6 flex max-w-xl gap-2"
      >
        <div className="relative flex-1">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            required
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Digite seu e-mail ou código DA-000000"
            className="h-12 w-full rounded-lg border border-input bg-card pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <Button type="submit" size="lg" disabled={loading}>
          {loading ? "Buscando..." : "Consultar"}
        </Button>
      </form>

      {/* Fluxo Visual do Processo */}
      <div className="mt-8 grid gap-3 rounded-xl border border-border bg-card p-4 text-xs sm:grid-cols-4">
        <div className="flex items-start gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy-soft font-bold text-primary">1</span>
          <div>
            <strong className="block text-foreground">Pedido gerado</strong>
            <span className="text-muted-foreground">Pague via PIX e envie o comprovante.</span>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy-soft font-bold text-primary">2</span>
          <div>
            <strong className="block text-foreground">Conferência DA</strong>
            <span className="text-muted-foreground">A tesouraria valida o pagamento.</span>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy-soft font-bold text-primary">3</span>
          <div>
            <strong className="block text-foreground">Pronto p/ retirada</strong>
            <span className="text-muted-foreground">Seu item fica separado na sede do DA.</span>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy-soft font-bold text-primary">4</span>
          <div>
            <strong className="block text-foreground">Retirada presencial</strong>
            <span className="text-muted-foreground">Apresente seu código DA-XXXXXX.</span>
          </div>
        </div>
      </div>

      {/* Lista de Resultados */}
      <div className="mt-7 space-y-4">
        {searched && !loading && orders.length === 0 && (
          <div className="rounded-xl border border-border bg-card p-8 text-center">
            <ShoppingBag size={32} className="mx-auto text-muted-foreground" />
            <h2 className="mt-3 text-lg font-bold">Nenhum pedido encontrado</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Confira se o e-mail ou código do pedido foi digitado exatamente como no momento da compra.
            </p>
            <Button asChild variant="outline" className="mt-5">
              <Link to="/produtos">Ir para a loja</Link>
            </Button>
          </div>
        )}

        {orders.map((order) => {
          const currentIdx = stepOrder.indexOf(order.status);
          const isCancelled = (order.status as string) === "cancelado";
          const itemsSummary = order.order_items
            .map((i) => `${i.quantity}x ${i.product_name}${i.size ? ` (${i.size})` : ""}`)
            .join(", ");

          const waText = encodeURIComponent(
            `Olá, Diretório Acadêmico! Segue o comprovante / consulta referente ao pedido *${order.code}* (${itemsSummary} — ${money(Number(order.total))}) em nome de *${order.full_name}*.`
          );

          const pixPayload = generatePixPayload({
            pixKey,
            beneficiary: pixBeneficiary,
            amount: Number(order.total),
          });

          return (
            <article key={order.id} className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-lg font-extrabold text-primary">{order.code}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${orderStatusBadge[order.status]}`}>
                      {orderStatusLabel[order.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Realizado em {formatDateTime(order.created_at)} · {order.full_name}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs text-muted-foreground">Total</span>
                  <p className="text-lg font-extrabold">{money(Number(order.total))}</p>
                </div>
              </div>

              {/* Barra de Progresso do Pedido */}
              {!isCancelled && (
                <div className="mt-4 grid grid-cols-4 gap-1.5">
                  {stepOrder.map((st, idx) => {
                    const done = currentIdx >= idx;
                    return (
                      <div key={st} className="space-y-1">
                        <div className={`h-1.5 rounded-full ${done ? "bg-gold" : "bg-muted"}`} />
                        <p className={`text-[10px] font-bold leading-tight ${done ? "text-foreground" : "text-muted-foreground"}`}>
                          {orderStatusLabel[st]}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Itens do Pedido */}
              <div className="mt-4 rounded-lg bg-muted/40 p-3 text-sm">
                <p className="text-xs font-bold uppercase text-muted-foreground">Itens do pedido</p>
                <ul className="mt-1.5 space-y-1">
                  {order.order_items.map((item) => (
                    <li key={item.id} className="flex justify-between font-medium">
                      <span>
                        {item.quantity}× {item.product_name} {item.size ? `· Tam. ${item.size}` : ""}
                      </span>
                      <span className="font-bold">{money(Number(item.unit_price) * item.quantity)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Ações e Comunicação Direta */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {order.status === "aguardando_pagamento" && (
                    <>
                      <Clock size={15} className="shrink-0 text-gold" />
                      <span>Envie o comprovante PIX para agilizar a baixa pela diretoria.</span>
                    </>
                  )}
                  {order.status === "pago" && (
                    <>
                      <CheckCircle2 size={15} className="shrink-0 text-success" />
                      <span>Pagamento confirmado! Aguarde a liberação para retirada.</span>
                    </>
                  )}
                  {order.status === "aguardando_retirada" && (
                    <>
                      <PackageCheck size={15} className="shrink-0 text-success" />
                      <span className="font-semibold text-foreground">Disponível para retirada na sede do DA!</span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {order.status === "aguardando_pagamento" && order.payment_method === "pix" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(pixPayload).catch(() => undefined);
                        setCopiedId(order.id);
                        setTimeout(() => setCopiedId(null), 2000);
                      }}
                    >
                      <Copy size={14} /> {copiedId === order.id ? "PIX Copiado!" : "Copiar PIX"}
                    </Button>
                  )}
                  {waDigits && (
                    <Button asChild size="sm" variant={order.status === "aguardando_pagamento" ? "default" : "outline"}>
                      <a href={`https://wa.me/${waDigits}?text=${waText}`} target="_blank" rel="noreferrer">
                        <MessageCircle size={14} />
                        {order.status === "aguardando_pagamento" ? "Enviar comprovante no WhatsApp" : "Falar com o DA"}
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}