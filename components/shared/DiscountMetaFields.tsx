"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { resolveDefaultDiscountName } from "@/lib/utils/discount-utils";

/**
 * Hook that keeps Discount Name auto-synced with the logged-in user's name
 * until manually edited or cleared by the user.
 */
export function useDiscountMeta(
  userName?: string | null,
  initialName?: string | null,
  initialReason?: string | null
) {
  const [discountName, setDiscountNameState] = useState<string>(() =>
    resolveDefaultDiscountName(userName, initialName)
  );
  const [discountReason, setDiscountReasonState] = useState<string>(() =>
    typeof initialReason === "string" ? initialReason : ""
  );
  const nameTouchedRef = useRef<boolean>(
    Boolean(typeof initialName === "string" && initialName.trim())
  );
  const userNameRef = useRef<string | null | undefined>(userName);
  userNameRef.current = userName;

  useEffect(() => {
    if (!nameTouchedRef.current && userName && userName.trim()) {
      setDiscountNameState(userName.trim());
    }
  }, [userName]);

  const setDiscountName = useCallback((value: string) => {
    nameTouchedRef.current = true;
    setDiscountNameState(value);
  }, []);

  const setDiscountReason = useCallback((value: string) => {
    setDiscountReasonState(value);
  }, []);

  const resetDiscountMeta = useCallback(
    (nextName?: string | null, nextReason?: string | null) => {
      const explicitName = typeof nextName === "string" ? nextName.trim() : "";
      nameTouchedRef.current = Boolean(explicitName);
      setDiscountNameState(resolveDefaultDiscountName(userNameRef.current, nextName));
      setDiscountReasonState(typeof nextReason === "string" ? nextReason : "");
    },
    []
  );

  return {
    discountName,
    setDiscountName,
    discountReason,
    setDiscountReason,
    resetDiscountMeta,
  };
}

export interface DiscountMetaFieldsProps {
  discountAmount: number;
  discountName: string;
  onDiscountNameChange: (value: string) => void;
  discountReason: string;
  onDiscountReasonChange: (value: string) => void;
  variant?: "default" | "compact" | "dark";
  alwaysVisible?: boolean;
  className?: string;
  disabled?: boolean;
}

/**
 * Shared Discount Name (mandatory when discount > 0) and Reason (optional) inputs.
 */
export const DiscountMetaFields: React.FC<DiscountMetaFieldsProps> = ({
  discountAmount,
  discountName,
  onDiscountNameChange,
  discountReason,
  onDiscountReasonChange,
  variant = "default",
  alwaysVisible = true,
  className = "",
  disabled = false,
}) => {
  const isDiscountApplied = Number(discountAmount) > 0;
  if (!alwaysVisible && !isDiscountApplied) {
    return null;
  }

  if (variant === "dark") {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${className}`}>
        <div>
          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Name {isDiscountApplied && <span className="text-rose-400">*</span>}
          </label>
          <input
            type="text"
            value={discountName}
            onChange={(e) => onDiscountNameChange(e.target.value)}
            placeholder="Staff / Approver name"
            disabled={disabled}
            required={isDiscountApplied}
            className="w-full px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
          />
        </div>
        <div>
          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            Reason <span className="text-slate-500 font-normal">(Optional)</span>
          </label>
          <input
            type="text"
            value={discountReason}
            onChange={(e) => onDiscountReasonChange(e.target.value)}
            placeholder="Optional reason"
            disabled={disabled}
            className="w-full px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
          />
        </div>
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 whitespace-nowrap shrink-0">
            Name{isDiscountApplied ? " *" : ""}:
          </span>
          <input
            type="text"
            value={discountName}
            onChange={(e) => onDiscountNameChange(e.target.value)}
            placeholder="Staff name"
            disabled={disabled}
            className="min-w-[165px] w-44 sm:w-48 bg-white border border-amber-200 rounded px-2 py-0.5 text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-400"
          />
        </div>
        <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600 whitespace-nowrap shrink-0">
            Reason:
          </span>
          <input
            type="text"
            value={discountReason}
            onChange={(e) => onDiscountReasonChange(e.target.value)}
            placeholder="Optional"
            disabled={disabled}
            className="min-w-[140px] w-40 sm:w-44 bg-white border border-slate-200 rounded px-2 py-0.5 text-[11px] font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-300"
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${className}`}>
      <div>
        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
          Name {isDiscountApplied && <span className="text-red-500">*</span>}
        </label>
        <input
          type="text"
          value={discountName}
          onChange={(e) => onDiscountNameChange(e.target.value)}
          placeholder="Enter name"
          disabled={disabled}
          required={isDiscountApplied}
          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
        />
      </div>
      <div>
        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
          Reason <span className="text-slate-400 font-normal">(Optional)</span>
        </label>
        <input
          type="text"
          value={discountReason}
          onChange={(e) => onDiscountReasonChange(e.target.value)}
          placeholder="Discount reason (optional)"
          disabled={disabled}
          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
        />
      </div>
    </div>
  );
};
