'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search } from 'lucide-react';

export function HomeSearchForm() {
  const router = useRouter();
  const [searchText, setSearchText] = useState('');
  const [searchMode, setSearchMode] = useState('');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchText.trim()) params.set('q', searchText.trim());
    if (searchMode) params.set('mode', searchMode);
    const qs = params.toString();
    router.push(qs ? `/teachers?${qs}` : '/teachers');
  };

  return (
    <form
      onSubmit={handleSearch}
      className="p-2 rounded-2xl glass-panel shadow-xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
    >
      <div className="flex items-center gap-2.5 flex-1 px-3 py-2">
        <Search className="h-5 w-5 text-emerald-500 shrink-0" />
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Subject, city, or teacher (e.g., Calculus, Python, Bengaluru)"
          className="w-full bg-transparent text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400"
        />
      </div>
      <select
        value={searchMode}
        onChange={(e) => setSearchMode(e.target.value)}
        aria-label="Teaching mode filter"
        className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-medium outline-none"
      >
        <option value="">All Modes</option>
        <option value="ONLINE">Online Live</option>
        <option value="IN_PERSON">Home Tuition</option>
      </select>
      <button
        type="submit"
        className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all"
      >
        Find Tutors <ArrowRight className="h-4 w-4" />
      </button>
    </form>
  );
}
