import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "CoursePilot — Agentic Course Planner",
  description: "Multi-agent, RAG-grounded academic course planning with human-in-the-loop approvals.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
