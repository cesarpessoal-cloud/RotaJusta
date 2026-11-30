import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  PjFleetVehicle,
  PjFleetVehicleCategory,
  Profile,
} from '../types';
import { formatBRL } from '../utils/pricing';
import {
  canAccessMerchantStorefront,
  isPendingPjMerchant,
  PJ_FLEET_CATEGORY_OPTIONS,
} from '../utils/storefront';

interface MerchantFleetTabProps {
  merchant: Profile;
  onSaveFleetVehicles: (params: {
    profileId: string;
    fleetVehicles: PjFleetVehicle[];
  }) => Promise<Profile>;
}

function parseMoneyInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? Math.max(0, Number(val.toFixed(2))) : 0;
  }
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.max(0, Number(val.toFixed(2))) : 0;
}

export function MerchantFleetTab({
  merchant,
  onSaveFleetVehicles,
}: MerchantFleetTabProps) {
  const canManageFleet = canAccessMerchantStorefront(merchant);
  const isPendingPj = isPendingPjMerchant(merchant);

  const [vehicles, setVehicles] = useState<PjFleetVehicle[]>(
    () => merchant.storefront?.fleetVehicles || []
  );
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<PjFleetVehicleCategory>(
    'Utilitário / Fiorino'
  );
  const [model, setModel] = useState('');
  const [capacityDescription, setCapacityDescription] = useState('');
  const [costPerKmStr, setCostPerKmStr] = useState('');
  const [baseFeeStr, setBaseFeeStr] = useState('');
  const [active, setActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const modelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setVehicles(merchant.storefront?.fleetVehicles || []);
  }, [merchant.id, merchant.storefront?.fleetVehicles]);

  const resetForm = () => {
    setEditingId(null);
    setCategory('Utilitário / Fiorino');
    setModel('');
    setCapacityDescription('');
    setCostPerKmStr('');
    setBaseFeeStr('');
    setActive(true);
    setErrorMsg(null);
  };

  const handleOpenNew = () => {
    resetForm();
    setSuccessMsg(null);
    setIsFormOpen(true);
    window.requestAnimationFrame(() => {
      modelInputRef.current?.focus();
    });
  };

  const handleStartEdit = (v: PjFleetVehicle) => {
    setEditingId(v.id);
    setCategory(v.category);
    setModel(v.model);
    setCapacityDescription(v.capacityDescription);
    setCostPerKmStr(v.costPerKm.toFixed(2).replace('.', ','));
    setBaseFeeStr(
      v.baseFee && v.baseFee > 0 ? v.baseFee.toFixed(2).replace('.', ',') : ''
    );
    setActive(v.active);
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsFormOpen(true);
    window.requestAnimationFrame(() => {
      modelInputRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!canManageFleet) {
      setErrorMsg(
        'Cadastro de veículos restrito a contas Pessoa Jurídica (PJ) aprovadas.'
      );
      return;
    }

    const cleanModel = model.trim();
    const cleanCapacity = capacityDescription.trim();
    const costPerKm = parseMoneyInput(costPerKmStr);
    const baseFee = parseMoneyInput(baseFeeStr);

    if (!cleanModel) {
      setErrorMsg('Informe o modelo ou identificação do veículo.');
      return;
    }
    if (!cleanCapacity) {
      setErrorMsg('Informe a capacidade ou uma descrição curta do veículo.');
      return;
    }
    if (costPerKm <= 0) {
      setErrorMsg('Informe um custo operacional por km (R$/km) maior que zero.');
      return;
    }

    const now = new Date().toISOString();
    const nextItem: PjFleetVehicle = {
      id: editingId || crypto.randomUUID(),
      profileId: merchant.id,
      category,
      model: cleanModel,
      capacityDescription: cleanCapacity,
      costPerKm,
      baseFee,
      active,
      createdAt:
        editingId
          ? vehicles.find((v) => v.id === editingId)?.createdAt || now
          : now,
      updatedAt: now,
    };

    const nextList = editingId
      ? vehicles.map((v) => (v.id === editingId ? nextItem : v))
      : [nextItem, ...vehicles];

    setIsSaving(true);
    try {
      const updated = await onSaveFleetVehicles({
        profileId: merchant.id,
        fleetVehicles: nextList,
      });
      setVehicles(updated.storefront?.fleetVehicles || nextList);
      setSuccessMsg(
        editingId
          ? `Veículo "${cleanModel}" atualizado no Supabase!`
          : `Veículo "${cleanModel}" cadastrado com sucesso!`
      );
      resetForm();
      setIsFormOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar os veículos no Supabase.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (vehicle: PjFleetVehicle) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setTogglingId(vehicle.id);
    const nextList = vehicles.map((v) =>
      v.id === vehicle.id
        ? { ...v, active: !v.active, updatedAt: new Date().toISOString() }
        : v
    );
    try {
      const updated = await onSaveFleetVehicles({
        profileId: merchant.id,
        fleetVehicles: nextList,
      });
      setVehicles(updated.storefront?.fleetVehicles || nextList);
      setSuccessMsg(
        !vehicle.active
          ? `Veículo "${vehicle.model}" ativado para busca de fretes.`
          : `Veículo "${vehicle.model}" pausado.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar status do veículo.'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (vehicle: PjFleetVehicle) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeletingId(vehicle.id);
    const nextList = vehicles.filter((v) => v.id !== vehicle.id);
    try {
      const updated = await onSaveFleetVehicles({
        profileId: merchant.id,
        fleetVehicles: nextList,
      });
      setVehicles(updated.storefront?.fleetVehicles || nextList);
      if (editingId === vehicle.id) {
        resetForm();
        setIsFormOpen(false);
      }
      setSuccessMsg(`Veículo "${vehicle.model}" removido.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao remover veículo.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (!canManageFleet) {
    return (
      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6 space-y-2">
        <h2 className="font-display text-lg font-bold text-amber-950">
          Meus Veículos e Tarifa por Km
        </h2>
        <p className="text-xs sm:text-sm text-amber-900">
          {isPendingPj
            ? 'Seu cadastro PJ/CNPJ está aguardando aprovação da administração. Assim que aprovado, você poderá cadastrar sua frota para aparecer no ranking de Pequena Mudança / Frete.'
            : 'Funcionalidade exclusiva para empresas / transportadores Pessoa Jurídica (PJ) aprovados.'}
        </p>
      </section>
    );
  }

  const activeCount = vehicles.filter((v) => v.active).length;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold text-zinc-900">
                Meus Veículos e Tarifa por Km
              </h2>
              <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800 tabular-nums">
                {activeCount} ativo(s) · {vehicles.length} total
              </span>
            </div>
            <p className="text-xs text-zinc-600 leading-relaxed max-w-2xl">
              Cadastre os veículos da sua empresa com custo por km e taxa base opcional.
              Veículos ativos aparecem automaticamente na busca de{' '}
              <strong>Pequena Mudança / Frete</strong> dos clientes PF ordenados pelo menor valor total estimado.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isFormOpen && !editingId) {
                setIsFormOpen(false);
              } else {
                handleOpenNew();
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            {isFormOpen && !editingId ? (
              <>
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Fechar Formulário</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>+ Cadastrar Veículo</span>
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <Check className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {isFormOpen && (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm sm:text-base font-bold text-zinc-900">
                {editingId ? 'Editar Veículo da Frota' : 'Novo Veículo da Frota'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setIsFormOpen(false);
                }}
                className="text-xs font-semibold text-zinc-600 hover:text-zinc-900"
              >
                Cancelar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pj-fleet-category"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Categoria do Veículo
                </label>
                <select
                  id="pj-fleet-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as PjFleetVehicleCategory)
                  }
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                >
                  {PJ_FLEET_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {
                    PJ_FLEET_CATEGORY_OPTIONS.find((o) => o.value === category)
                      ?.hint
                  }
                </p>
              </div>

              <div>
                <label
                  htmlFor="pj-fleet-model"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Modelo / Identificação
                </label>
                <input
                  ref={modelInputRef}
                  id="pj-fleet-model"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Ex: Fiat Fiorino 1.4 ou Hyundai HR Baú"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="pj-fleet-capacity"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Capacidade / Descrição Curta
              </label>
              <input
                id="pj-fleet-capacity"
                type="text"
                value={capacityDescription}
                onChange={(e) => setCapacityDescription(e.target.value)}
                placeholder="Ex: Até 650 kg · Ideal para sofá, geladeira e caixas"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 items-start">
              <div>
                <label
                  htmlFor="pj-fleet-cost-km"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Custo por km (R$/km) *
                </label>
                <input
                  id="pj-fleet-cost-km"
                  type="text"
                  inputMode="decimal"
                  value={costPerKmStr}
                  onChange={(e) => setCostPerKmStr(e.target.value)}
                  placeholder="Ex: 4,50"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pj-fleet-base-fee"
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Taxa base opcional (R$)
                </label>
                <input
                  id="pj-fleet-base-fee"
                  type="text"
                  inputMode="decimal"
                  value={baseFeeStr}
                  onChange={(e) => setBaseFeeStr(e.target.value)}
                  placeholder="Ex: 40,00 (ou vazio = 0)"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 sm:mt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span className="text-xs font-semibold text-zinc-800">
                  Veículo ativo na busca
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setIsFormOpen(false);
                }}
                className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSaving
                    ? 'Salvando no Supabase...'
                    : editingId
                    ? 'Salvar Alterações'
                    : 'Salvar Veículo'}
                </span>
              </button>
            </div>
          </form>
        )}

        {vehicles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/60 p-8 text-center space-y-2">
            <Truck className="mx-auto h-8 w-8 text-zinc-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-zinc-800">
              Nenhum veículo cadastrado na sua frota PJ ainda
            </p>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              Cadastre seus veículos (Utilitário/Fiorino, VUC/HR, Caminhão Baú, Carro ou Moto)
              com valor por km para receber solicitações de Pequena Mudança e Frete.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {vehicles.map((v) => {
              const isBusy = togglingId === v.id || deletingId === v.id;
              return (
                <article
                  key={v.id}
                  className={`rounded-xl border p-4 transition-colors space-y-3 ${
                    v.active
                      ? 'border-zinc-200 bg-white'
                      : 'border-zinc-200 bg-zinc-50/80 opacity-80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-bold text-sky-900">
                          {v.category}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            v.active
                              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                              : 'bg-zinc-200 text-zinc-700'
                          }`}
                        >
                          {v.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-zinc-900 truncate">
                        {v.model}
                      </h3>
                      <p className="text-xs text-zinc-600 leading-relaxed">
                        {v.capacityDescription}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2 text-xs">
                    <div>
                      <span className="text-[10px] uppercase tracking-wide text-zinc-500 block">
                        Tarifa por km
                      </span>
                      <span className="font-mono font-bold text-emerald-700 tabular-nums">
                        {formatBRL(v.costPerKm)}/km
                      </span>
                    </div>
                    <div className="border-l border-zinc-200 pl-3">
                      <span className="text-[10px] uppercase tracking-wide text-zinc-500 block">
                        Taxa base opcional
                      </span>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                        {v.baseFee && v.baseFee > 0
                          ? formatBRL(v.baseFee)
                          : 'Sem taxa base'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStartEdit(v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                        v.active
                          ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      {v.active ? (
                        <>
                          <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Desativar</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ativar</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(v)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
