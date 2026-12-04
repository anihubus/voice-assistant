"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Brain,
  Check,
  Edit3,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { MemoryCategory, MemoryItem } from "@/types/sally";

const CATEGORIES: Array<{ value: MemoryCategory | "all"; label: string }> = [
  { value: "all", label: "All Memories" },
  { value: "personal", label: "Personal" },
  { value: "interests", label: "Interests" },
  { value: "goals", label: "Goals" },
  { value: "projects", label: "Projects" },
  { value: "people", label: "People" },
  { value: "preferences", label: "Preferences" },
  { value: "general", label: "General" },
];

export default function MemoryPage() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Add manual memory state
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("personal");
  const [newImportance, setNewImportance] = useState(4);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit memory state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<MemoryCategory>("general");
  const [editImportance, setEditImportance] = useState(3);

  const fetchMemoriesList = useCallback(async () => {
    const sess = await fetch("/api/auth/session");
    const sessData = await sess.json();
    if (!sessData.authenticated) {
      await fetch("/api/auth/session", { method: "POST" });
    }
    const res = await fetch("/api/memories");
    if (res.ok) {
      const data = await res.json();
      return (data.memories ?? []) as MemoryItem[];
    }
    return null;
  }, []);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchMemoriesList();
      if (list) setMemories(list);
    } finally {
      setLoading(false);
    }
  }, [fetchMemoriesList]);

  useEffect(() => {
    let active = true;
    fetchMemoriesList()
      .then((list) => {
        if (active && list) setMemories(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchMemoriesList]);

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      if (categoryFilter !== "all" && m.category !== categoryFilter) return false;
      if (
        searchQuery.trim() &&
        !m.content.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [categoryFilter, memories, searchQuery]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newContent.trim().length < 3) return;
    setCreating(true);
    setNotice(null);
    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: newContent.trim(),
          category: newCategory,
          importance: newImportance,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setNewContent("");
        if (data.deduplicated) {
          setNotice("A very similar memory already exists, Boss.");
        } else {
          setNotice("Memory stored in SALLY's long-term core.");
        }
        await loadMemories();
      }
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditContent(m.content);
    setEditCategory(m.category);
    setEditImportance(m.importance);
  };

  const handleSaveEdit = async (id: string) => {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: editContent.trim(),
        category: editCategory,
        importance: editImportance,
      }),
    });
    if (res.ok) {
      setEditingId(null);
      await loadMemories();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setMemories((prev) => prev.filter((m) => m.id !== id));
    }
  };

  return (
    <div className="min-h-screen max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2.5 rounded-xl glass-panel text-zinc-300 hover:text-white transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-[0.18em] text-white flex items-center gap-2">
              <Brain className="w-5 h-5 text-[#ff3046]" />
              <span>SALLY MEMORY CORE</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Persistent personal facts automatically learned or manually curated by Boss
            </p>
          </div>
        </div>
        <span className="font-mono text-xs px-3 py-1.5 rounded-full glass-panel text-[#00e5ff]">
          {memories.length} Stored Memories
        </span>
      </div>

      {/* Add Manual Memory Form */}
      <form
        onSubmit={handleAddMemory}
        className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-[#00e5ff]">
          <Sparkles className="w-4 h-4" />
          <span>Add Personal Memory Manually</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="e.g. Working on SALLY AI voice assistant and YouTube automation channel"
            className="sm:col-span-6 h-11 rounded-xl bg-black/70 border border-white/15 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff3046] focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="sm:col-span-3 h-11 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#ff3046] focus:outline-none"
          >
            {CATEGORIES.filter((c) => c.value !== "all").map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={newImportance}
            onChange={(e) => setNewImportance(Number(e.target.value))}
            className="sm:col-span-1 h-11 rounded-xl bg-black/70 border border-white/15 px-2 text-xs text-white focus:border-[#ff3046] focus:outline-none"
          >
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                P{n}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={creating || newContent.trim().length < 3}
            className="sm:col-span-2 h-11 rounded-xl bg-[#ff3046] hover:bg-[#ff495d] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? "Saving..." : "Save"}</span>
          </button>
        </div>

        {notice && <p className="text-xs text-[#00e5ff]">{notice}</p>}
      </form>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setCategoryFilter(cat.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                categoryFilter === cat.value
                  ? "bg-[#00e5ff] text-black font-semibold"
                  : "glass-panel text-zinc-300 hover:text-white"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search memories..."
            className="w-full h-10 rounded-xl bg-black/70 border border-white/15 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#00e5ff] focus:outline-none"
          />
        </div>
      </div>

      {/* Memories List */}
      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#ff3046]" />
        </div>
      ) : filteredMemories.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-sm text-zinc-400">
          No memories match this filter yet, Boss. Talk to SALLY or add one above.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredMemories.map((m) => {
            const isEditing = editingId === m.id;
            return (
              <div
                key={m.id}
                className="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={3}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-xl bg-black/80 border border-[#00e5ff]/50 p-2.5 text-sm text-white focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as MemoryCategory)
                        }
                        className="h-9 rounded-lg bg-black/70 border border-white/15 px-2 text-xs text-white"
                      >
                        {CATEGORIES.filter((c) => c.value !== "all").map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={editImportance}
                        onChange={(e) => setEditImportance(Number(e.target.value))}
                        className="h-9 rounded-lg bg-black/70 border border-white/15 px-2 text-xs text-white"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            Priority {n}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(m.id)}
                        className="h-9 px-3 rounded-lg bg-[#00e5ff] text-black text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-9 px-2.5 rounded-lg bg-white/10 text-zinc-300 text-xs cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-zinc-100 leading-relaxed">
                      {m.content}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <span className="px-2 py-0.5 rounded-full bg-[#ff3046]/20 border border-[#ff3046]/35 text-[#ff9aa6] uppercase">
                          {m.category}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-white/5 text-zinc-400">
                          {m.source}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#00e5ff]/10 text-[#00e5ff]">
                          P{m.importance}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(m)}
                          aria-label="Edit memory"
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          aria-label="Delete memory"
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-[#ff3046]/25 text-zinc-400 hover:text-[#ff3046] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
