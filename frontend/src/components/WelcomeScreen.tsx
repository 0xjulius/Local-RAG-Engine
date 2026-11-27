import React, { useState } from "react";

interface WelcomeScreenProps {
  accessCode?: string;
  onEnter: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ accessCode, onEnter }) => {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  const requiresCode = Boolean(accessCode && accessCode.trim().length > 0);

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requiresCode) {
      onEnter();
      return;
    }
    if (input.trim() === accessCode!.trim()) {
      setError("");
      onEnter();
    } else {
      setError("Väärä salasana");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-neutral-100 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-neutral-900 p-7 space-y-5">
        <div>
          <h1 className="text-xl font-semibold">RAG Assistant</h1>
          <p className="text-sm text-neutral-400 mt-1">
            Hae tietoa ja keskustele ladatuista dokumenteista.
          </p>
        </div>

        <form onSubmit={handleStart} className="space-y-4">
          {requiresCode && (
            <div>
              <label className="block text-xs text-neutral-400 mb-1">Salasana</label>
              <input
                type="password"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Syötä salasana"
                autoFocus
                className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm focus:outline-none focus:border-neutral-400"
              />
            </div>
          )}

          {error && <p className="text-xs text-red-400">{error}</p>}

          <button
            type="submit"
            className="w-full rounded-lg bg-white text-neutral-950 py-2 text-sm font-medium hover:bg-neutral-200 transition"
          >
            Aloita
          </button>
        </form>
      </div>
    </div>
  );
};