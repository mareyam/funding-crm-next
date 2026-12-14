'use client';
import { createContext, useContext } from 'react';

export type Session = { userId: string; email: string; memberId: string; workspaceId: string; name: string; role: 'owner' | 'agent'; color: string; workspace: string };
const Ctx = createContext<Session | null>(null);

export function SessionProvider({ value, children }: { value: Session; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
