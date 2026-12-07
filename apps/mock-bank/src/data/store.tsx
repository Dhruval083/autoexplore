import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { StringKey } from '../i18n/strings';
import { newReference } from './format';
import { accounts, initialPayees, initialProfile, type Account, type Payee, type ProfileField } from './mockData';

export interface ReviewLine {
  label: StringKey;
  value: string;
}

/** What a form hands to its review screen. */
export interface PendingRequest {
  kind: string;
  lines: ReviewLine[];
}

export interface CompletedRequest extends PendingRequest {
  reference: string;
  time: Date;
}

interface StoreValue {
  accounts: Account[];
  payees: Payee[];
  addPayee: (payee: Omit<Payee, 'id'>) => void;
  renamePayee: (id: string, name: string) => void;
  deletePayee: (id: string) => void;
  profile: typeof initialProfile;
  updateProfile: (field: ProfileField, value: string) => void;
  pending: PendingRequest | null;
  setPending: (request: PendingRequest | null) => void;
  completed: CompletedRequest | null;
  /** Turns the pending request into a completed one (Confirm on a review screen). */
  complete: () => void;
  /** Completes a request that has no review screen of its own (the card application). */
  completeWith: (request: PendingRequest) => void;
}

const StoreContext = createContext<StoreValue | null>(null);

/**
 * In-memory data of the sample bank. Nothing is saved anywhere, so every new login starts from
 * the same data. A deleted payee is therefore "soft": it is back after the next login.
 */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [payees, setPayees] = useState<Payee[]>(initialPayees);
  const [profile, setProfile] = useState(initialProfile);
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [completed, setCompleted] = useState<CompletedRequest | null>(null);

  const addPayee = useCallback((payee: Omit<Payee, 'id'>) => {
    setPayees((list) => [...list, { ...payee, id: `payee-${Date.now()}` }]);
  }, []);

  const renamePayee = useCallback((id: string, name: string) => {
    setPayees((list) => list.map((payee) => (payee.id === id ? { ...payee, name } : payee)));
  }, []);

  const deletePayee = useCallback((id: string) => {
    setPayees((list) => list.filter((payee) => payee.id !== id));
  }, []);

  const updateProfile = useCallback((field: ProfileField, value: string) => {
    setProfile((current) => ({ ...current, [field]: value }));
  }, []);

  const completeWith = useCallback((request: PendingRequest) => {
    setCompleted({ ...request, reference: newReference(), time: new Date() });
    setPending(null);
  }, []);

  const complete = useCallback(() => {
    if (pending) completeWith(pending);
  }, [pending, completeWith]);

  const value = useMemo<StoreValue>(
    () => ({ accounts, payees, addPayee, renamePayee, deletePayee, profile, updateProfile, pending, setPending, completed, complete, completeWith }),
    [payees, addPayee, renamePayee, deletePayee, profile, updateProfile, pending, completed, complete, completeWith],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}
