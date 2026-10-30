'use client';
import { createContext, useContext } from 'react';

export interface Me { id: number; name: string; role: string; roleLabel: string; superAdmin: boolean; isStudent: boolean; menu: { id?: string; label?: string; desc?: string; items: { slug: string; label: string; desc?: string; hub?: string }[] }[]; tabs: Record<string, { label: string; pages: { slug: string; label: string }[] }[]> }
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;
