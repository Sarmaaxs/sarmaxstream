import React, { useState, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import SearchBox from "@/components/SearchBox";

export default function Navbar() {
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const navQ = location.pathname === "/search" ? new URLSearchParams(location.search).get("q") || "" : "";

  const links = [
    { label: "Home", to: "/" },
    { label: "Movies", to: "/search?genre=movie" },
    { label: "TV Shows", to: "/search?genre=tv" },
    { label: "Horror", to: "/search?genre=horror" },
    { label: "Anime", to: "/anime" },
  ];

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 pt-safe transition-all duration-300 ${
        scrolled ? "glass border-b border-border/60" : "bg-gradient-to-b from-black/80 to-transparent"
      }`}
    >
      <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-10 h-16 flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2 shrink-0">
          <span className="font-display font-bold text-lg tracking-tight">
            sarmax<span className="text-primary">stream</span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="hover:text-foreground transition-colors">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden sm:block flex-1 max-w-md ml-auto">
          <SearchBox size="nav" initial={navQ} />
        </div>
      </div>
    </header>
  );
}