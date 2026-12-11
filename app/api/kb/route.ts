import { NextResponse } from "next/server";
import { allChunks } from "@/lib/rag";

export async function GET() {
  return NextResponse.json({ chunks: allChunks().map(({ id, docTitle, section, text, kind, effective, source }) => ({ id, docTitle, section, text, kind, effective, source })) });
}
