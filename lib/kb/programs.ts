// Structured form of the degree requirements described in the BSCS / BSDS documents.
// (Kept in sync with lib/kb/documents.ts; cited as BSCS-* / BSDS-* chunks.)
export interface ProgramReq {
  name: "BS Computer Science" | "BS Data Science";
  core: string[];
  coreCitation: string;
  electives: { count: number; pool: (code: string) => boolean; citation: string };
  genEd: { required: string[]; chooseTwo: string[]; citation: string };
  capstone?: string;
  tracks: Record<string, { courses: string[]; chooseOne?: string[] }>;
}

export const PROGRAMS: Record<string, ProgramReq> = {
  "BS Computer Science": {
    name: "BS Computer Science",
    core: ["CS 101", "CS 102", "CS 210", "CS 220", "CS 230", "CS 310", "MATH 120", "MATH 130", "MATH 150", "MATH 210", "MATH 220"],
    coreCitation: "BSCS-2",
    electives: {
      count: 5,
      pool: (c) => (/^CS [34]\d\d$/.test(c) && c !== "CS 310" && c !== "CS 480") || ["DS 310", "DS 320", "MATH 310"].includes(c),
      citation: "BSCS-4",
    },
    genEd: { required: ["ENG 101", "ENG 210", "PHIL 220"], chooseTwo: ["ECON 101", "PSYC 101", "HIST 150", "BUS 230"], citation: "BSCS-6" },
    capstone: "CS 480",
    tracks: {
      ai: { courses: ["CS 340", "CS 345"], chooseOne: ["CS 410", "CS 420", "CS 490"] },
      security: { courses: ["CS 330", "CS 350", "CS 450"] },
      systems: { courses: ["CS 330", "CS 430", "CS 440"] },
      data: { courses: ["CS 320", "DS 310", "DS 320"] },
    },
  },
  "BS Data Science": {
    name: "BS Data Science",
    core: ["CS 101", "CS 102", "DS 200", "DS 310", "DS 320", "DS 410", "CS 320", "CS 340", "MATH 120", "MATH 130", "MATH 210", "MATH 220"],
    coreCitation: "BSDS-2",
    electives: { count: 3, pool: (c) => ["CS 345", "CS 410", "CS 420", "CS 440", "MATH 310", "CS 490"].includes(c), citation: "BSDS-3" },
    genEd: { required: ["ENG 101", "ENG 210", "PHIL 220"], chooseTwo: ["ECON 101", "PSYC 101", "HIST 150", "BUS 230"], citation: "BSDS-4" },
    tracks: { ai: { courses: ["CS 345"], chooseOne: ["CS 410", "CS 420", "CS 490"] }, data: { courses: ["DS 410"] }, systems: { courses: ["CS 440"] } },
  },
};

export const INTEREST_TAGS: Record<string, string[]> = {
  ai: ["ai"],
  security: ["security"],
  systems: ["systems", "networks"],
  data: ["data"],
  web: ["web"],
  theory: ["theory"],
  software: ["software"],
  business: ["business"],
  ethics: ["ethics"],
};
