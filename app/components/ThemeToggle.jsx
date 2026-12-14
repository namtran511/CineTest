"use client";
import { useCallback, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "cinestar-theme";
const THEME_EVENT = "cinestar-theme-change";

function readCurrentTheme() {
    if (typeof document === "undefined") return "dark";
    const attr = document.documentElement.dataset.theme;
    if (attr === "light" || attr === "dark") return attr;
    try {
        return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
    } catch {
        return "dark";
    }
}

export function applyTheme(next) {
    const value = next === "light" ? "light" : "dark";
    if (typeof document !== "undefined") {
        document.documentElement.dataset.theme = value;
        document.documentElement.style.colorScheme = value;
    }
    try {
        localStorage.setItem(STORAGE_KEY, value);
    } catch {
        /* Theme still works when storage is unavailable. */
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: value }));
    }
}

export function useTheme() {
    const [theme, setTheme] = useState("dark");

    useEffect(() => {
        const initial = readCurrentTheme();
        queueMicrotask(()=>setTheme(initial));
        document.documentElement.dataset.theme = initial;
        document.documentElement.style.colorScheme = initial;

        const onThemeChange = (event) => {
            setTheme(event.detail === "light" ? "light" : readCurrentTheme());
        };
        const onStorage = (event) => {
            if (event.key !== STORAGE_KEY) return;
            const synced = event.newValue === "light" ? "light" : "dark";
            document.documentElement.dataset.theme = synced;
            document.documentElement.style.colorScheme = synced;
            setTheme(synced);
        };
        window.addEventListener(THEME_EVENT, onThemeChange);
        window.addEventListener("storage", onStorage);
        return () => {
            window.removeEventListener(THEME_EVENT, onThemeChange);
            window.removeEventListener("storage", onStorage);
        };
    }, []);

    const toggleTheme = useCallback(() => {
        const next = readCurrentTheme() === "light" ? "dark" : "light";
        applyTheme(next);
        setTheme(next);
    }, []);

    return { theme, isLight: theme === "light", setTheme: applyTheme, toggleTheme };
}

export default function ThemeToggle({ className = "" }) {
    const { isLight, toggleTheme } = useTheme();
    const label = isLight ? "Đổi sang nền đen" : "Đổi sang nền trắng";

    return (
        <button
            type="button"
            className={`theme-toggle ${className}`.trim()}
            title={label}
            aria-label={label}
            onClick={toggleTheme}
        >
            {isLight ? <Moon size={16} /> : <Sun size={16} />}
            <span className="theme-toggle-label">{isLight ? "Nền đen" : "Nền trắng"}</span>
        </button>
    );
}
