import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, Download, Loader2, MessageCircle, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { Constants } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { money } from "@/lib/catalog";
import { formatDateTime } from "@/lib/data";
import { type OrderStatus, orderStatusBadge, orderStatusLabel } from "@/lib/orders";
import { Panel, inputClass } from "./form";

const statuses = Constants.public.Enums.order_status.filter((s) => s !== "em_producao");

export function OrdersAdmin() {
  const queryClient = useQueryClient();
  const { settings } = useSiteSettings();
  const [filter, setFilter] = useState<OrderStatus | "todos">("todos");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<OrderStatus>(statuses[0] ?? "pago");
  const [bulkBusy, setBulkBusy] = useState(false);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, order_items(*)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const summary = useMemo(() => {
    const valid = orders.filter((o) => o.status !== "cancelado");
    const confirmed = valid.filter((o) => o.status === "pago" || o.status === "aguardando_retirada" || o.status === "entregue");
    const pending = valid.filter((o) => o.status === "aguardando_pagamento");
    return {
      totalCount: valid.length,
      confirmedRevenue: confirmed.reduce((acc, o) => acc + Number(o.total), 0),
      pendingCount: pending.length,
      pendingRevenue: pending.reduce((acc, o) => acc + Number(o.total), 0),
    };
  }, [orders]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter !== "todos" && o.status !== filter) return false;
      if (!term) return true;
      return (
        o.code.toLowerCase().includes(term) ||
        o.full_name.toLowerCase().includes(term) ||
        o.email.toLowerCase().includes(term)
      );
    });
  }, [orders, filter, q]);

  const visibleIds = visible.map((o) => o.id);
  const allVisibleSelected = visible.length > 0 && visibleIds.every((id) => selected.includes(id));

  const toggleOne = (id: string) => {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelected((cur) => cur.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelected((cur) => Array.from(new Set([...cur, ...visibleIds])));
    }
  };

  const setStatus = async (id: string, status: OrderStatus) => {
    await supabase.from("orders").update({ status }).eq("id", id);
    queryClient.invalidateQueries({ queryKey: ["admin"] });
  };

  const applyBulkStatus = async () => {
    if (!selected.length || bulkBusy) return;
    setBulkBusy(true);
    const { error } = await supabase.from("orders").update({ status: bulkStatus }).in("id", selected);
    setBulkBusy(false);
    if (!error) {
      setSelected([]);
      queryClient.invalidateQueries({ queryKey: ["admin"] });
    }
  };

  const exportCsv = () => {
    const header = ["Código", "Data", "Aluno", "E-mail", "Itens", "Total", "Status"];
    const lines = visible.map((o) => [
      o.code,
      formatDateTime(o.created_at),
      o.full_name,
      o.email,
      o.order_items.map((it) => `${it.quantity}x ${it.product_name}${it.size ? ` (${it.size})` : ""}`).join(" | "),
      Number(o.total).toFixed(2).replace(".", ","),
      orderStatusLabel[o.status],
    ]);
    const csv = [header, ...lines].map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `pedidos-da-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const waDigits = (settings.whatsapp_number ?? "").replace(/\D/g, "");

  return (
    <Panel
      title="Pedidos"
      subtitle="Controle financeiro, baixa em lote e acompanhamento das retiradas presenciais."
      action={
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!visible.length}>
          <Download size={15} /> Exportar planilha
        </Button>
      }
    >
      {/* Resumo Financeiro */}
      <div className="grid grid-cols-2 gap-3 border-b border-border bg-muted/30 p-5 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-[11px] font-bold uppercase text-muted-foreground">Pedidos ativos</p>
          <p className="mt-1 text-xl font-bold">{summary.totalCount}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-[11px] font-bold uppercase text-muted-foreground">Receita confirmada</p>
          <p className="mt-1 text-xl font-bold text-success">{money(summary.confirmedRevenue)}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-[11px] font-bold uppercase text-muted-foreground">Aguardando PIX</p>
          <p className="mt-1 text-xl font-bold text-gold">{summary.pendingCount}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-[11px] font-bold uppercase text-muted-foreground">A receber</p>
          <p className="mt-1 text-xl font-bold">{money(summary.pendingRevenue)}</p>
        </div>
      </div>

      {/* Busca e Filtros */}
      <div className="space-y-3 border-b border-border px-5 py-4">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por código do pedido, nome ou e-mail do aluno..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto pb-1">
          {(["todos", ...statuses] as const).map((s) => (
            <button
              key={s}
              onClick={() => {
                setFilter(s);
                setSelected([]);
              }}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold ${
                filter === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground"
              }`}
            >
              {s === "todos" ? "Todos" : orderStatusLabel[s]}
            </button>
          ))}
        </div>
      </div>

      {selected.length > 0 && (
        <div className="mx-5 my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/50 bg-muted/80 p-3">
          <div className="flex items-center gap-2 text-xs font-bold">
            <CheckSquare size={16} className="text-gold" />
            <span>
              {selected.length} pedido{selected.length === 1 ? "" : "s"} selecionado{selected.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as OrderStatus)}
              aria-label="Novo status para pedidos selecionados"
              className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-bold outline-none focus:ring-2 focus:ring-ring"
            >
              {statuses.map((s) => (
                <option key={s} value={s}>
                  Mudar para: {orderStatusLabel[s]}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={applyBulkStatus} disabled={bulkBusy}>
              {bulkBusy ? <Loader2 size={14} className="animate-spin" /> : "Aplicar em lote"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])} aria-label="Limpar seleção">
              <X size={15} />
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  disabled={visible.length === 0}
                  aria-label="Selecionar todos os pedidos visíveis"
                  className="size-4 accent-gold"
                />
              </th>
              <th className="px-4 py-3">Pedido</th>
              <th className="px-4 py-3">Aluno</th>
              <th className="px-4 py-3">Itens</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-5 py-8">
                  <div className="h-8 animate-pulse rounded bg-muted" />
                </td>
              </tr>
            )}
            {visible.map((o) => {
              const isChecked = selected.includes(o.id);
              const clientPhone = ((o as { phone?: string | null }).phone ?? "").replace(/\D/g, "");
              const targetPhone = clientPhone.length >= 10 ? (clientPhone.startsWith("55") ? clientPhone : `55${clientPhone}`) : waDigits;
              const waMsg = encodeURIComponent(
                `Olá, ${o.full_name}! Aqui é do Diretório Acadêmico de Direito sobre o seu pedido *${o.code}* (${orderStatusLabel[o.status]}).`
              );
              return (
                <tr key={o.id} className={`border-t border-border transition-colors ${isChecked ? "bg-muted/50" : ""}`}>
                  <td className="px-4 py-4">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOne(o.id)}
                      aria-label={`Selecionar pedido ${o.code}`}
                      className="size-4 accent-gold"
                    />
                  </td>
                  <td className="px-4 py-4 font-bold">
                    {o.code}
                    <p className="text-xs font-normal text-muted-foreground">{formatDateTime(o.created_at)}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold">
                    <div className="flex items-center gap-2">
                      <span>{o.full_name}</span>
                      {targetPhone && (
                        <a
                          href={`https://wa.me/${targetPhone}?text=${waMsg}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Enviar mensagem no WhatsApp"
                          className="inline-flex size-6 items-center justify-center rounded-full bg-success-soft text-success hover:opacity-80"
                        >
                          <MessageCircle size={13} />
                        </a>
                      )}
                    </div>
                    <p className="text-xs font-normal text-muted-foreground">{o.email}</p>
                  </td>
                  <td className="px-4 py-4 text-muted-foreground">
                    {o.order_items.map((it) => `${it.quantity}× ${it.product_name}${it.size ? ` · ${it.size}` : ""}`).join(", ")}
                  </td>
                  <td className="px-4 py-4 font-bold">{money(Number(o.total))}</td>
                  <td className="px-4 py-4">
                    <select
                      value={o.status}
                      onChange={(e) => setStatus(o.id, e.target.value as OrderStatus)}
                      className={`rounded-full border-0 px-2.5 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-ring ${orderStatusBadge[o.status]}`}
                    >
                      {statuses.map((s) => (
                        <option key={s} value={s}>
                          {orderStatusLabel[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
            {!isLoading && visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-muted-foreground">
                  Nenhum pedido{filter === "todos" && !q ? "" : " encontrado com esses filtros"}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}