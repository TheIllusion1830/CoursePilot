// Synthetic knowledge-base documents for the fictional Northbridge Institute of Technology.
// These are chunked by section and indexed by the RAG pipeline (lib/rag).
import type { KBFact, DocChunk } from "../types";

interface KBSection { heading: string; text: string; facts?: KBFact[] }
interface KBDoc { docId: string; title: string; kind: DocChunk["kind"]; effective: string; source: string; sections: KBSection[] }

export const DOCUMENTS: KBDoc[] = [
  {
    docId: "POL", title: "Academic Policies Handbook 2026-27", kind: "policy", effective: "2026-08-15",
    source: "NIT Registrar - Academic Policies Handbook 2026-27",
    sections: [
      { heading: "Credit load and full-time status", text: "Undergraduate students are full-time when enrolled in 12 or more credits. The standard maximum load is 18 credits per semester. Students who wish to enrol in more than 18 credits must request a credit overload." },
      { heading: "Credit overload", text: "A credit overload of 19 to 21 credits may be granted only to students with a cumulative GPA of 3.30 or higher, and only with written approval from the student's academic advisor submitted before registration. Loads above 21 credits are never permitted. Students below a 3.30 GPA must keep their load at 18 credits or fewer." },
      { heading: "Academic probation", text: "Students whose cumulative GPA falls below 2.00 are placed on academic probation. Students on probation may enrol in at most 13 credits and must meet with an advisor before registering." },
      { heading: "Merit scholarship enrolment requirement", text: "Recipients of the NIT Merit Scholarship must remain enrolled in at least 15 credits each semester to keep the award. Dropping below 15 credits after the add/drop deadline results in a pro-rated reduction." },
      { heading: "Prerequisites and waivers", text: "Students must have completed all prerequisites with a grade of C- or better before the course begins. Prerequisites may not be taken concurrently unless the catalog explicitly says so. A prerequisite waiver requires an instructor-approved petition; advising tools cannot grant waivers automatically." },
      { heading: "Time conflicts", text: "Students may not register for sections whose meeting times overlap. The registration system rejects schedules with time conflicts." },
      { heading: "Registration windows and deadlines", text: "Spring 2027 registration opens on 30 November 2026 for seniors, 2 December for juniors, 4 December for sophomores and 7 December for first-year students. The last day to add or drop a course without a W grade is 22 January 2027. The last day to withdraw with a W grade is 26 March 2027. Classes begin on 11 January 2027." },
      { heading: "Waitlists", text: "When a section is full, students may join its waitlist. A student may be waitlisted for at most two sections at a time, and waitlisted credits do not count toward the enrolled credit total or full-time status." },
      { heading: "Pass/fail option", text: "Students may take at most one course per semester on a pass/fail basis. Courses taken pass/fail cannot satisfy major, core or general-education requirements." },
      { heading: "Repeating courses", text: "A course may be repeated once to replace a grade. Courses already passed cannot be repeated for credit." },
    ],
  },
  {
    docId: "BSCS", title: "B.S. in Computer Science - Degree Requirements (2026-27 Catalog)", kind: "program", effective: "2026-08-15",
    source: "NIT Catalog 2026-27, Department of Computer Science",
    sections: [
      { heading: "Overview", text: "The B.S. in Computer Science requires 120 credits. Students complete the CS core, the mathematics core, five upper-division CS electives, the senior capstone and general-education requirements." },
      { heading: "CS core", text: "Required CS core courses: CS 101 Introduction to Programming, CS 102 Data Structures, CS 210 Computer Organization, CS 220 Design and Analysis of Algorithms, CS 230 Software Engineering and CS 310 Operating Systems." },
      { heading: "Mathematics core", text: "Required mathematics: MATH 120 Calculus I, MATH 130 Calculus II, MATH 150 Discrete Mathematics, MATH 210 Probability and Statistics and MATH 220 Linear Algebra." },
      { heading: "Upper-division electives", text: "Students complete five CS electives numbered 300 or above (excluding CS 310 and CS 480). Up to one elective may be replaced by DS 310, DS 320 or MATH 310." },
      { heading: "Senior capstone", text: "CS 480 Senior Capstone Project is required. It requires CS 230 and at least 90 earned credits." },
      { heading: "General education", text: "Required general education: ENG 101 Academic Writing, ENG 210 Technical Communication and PHIL 220 Ethics in Technology, plus two social science or humanities courses (for example ECON 101, PSYC 101, HIST 150 or BUS 230)." },
      { heading: "Specialisation tracks", text: "Optional tracks are recognised on the transcript. Artificial Intelligence track: CS 340 Machine Learning, CS 345 Artificial Intelligence and one of CS 410, CS 420 or CS 490. Security track: CS 330, CS 350 and CS 450. Systems track: CS 330, CS 430 and CS 440. Data track: CS 320, DS 310 and DS 320. Track courses count as upper-division electives." },
    ],
  },
  {
    docId: "BSDS", title: "B.S. in Data Science - Degree Requirements (2026-27 Catalog)", kind: "program", effective: "2026-08-15",
    source: "NIT Catalog 2026-27, School of Data Science",
    sections: [
      { heading: "Overview", text: "The B.S. in Data Science requires 120 credits, combining programming, statistics, machine learning and data systems." },
      { heading: "Core", text: "Required core courses: CS 101, CS 102, DS 200, DS 310, DS 320, DS 410, CS 320 Database Systems, CS 340 Machine Learning, MATH 120, MATH 130, MATH 210 and MATH 220." },
      { heading: "Electives", text: "Students complete three electives from CS 345, CS 410, CS 420, CS 440, MATH 310 or CS 490." },
      { heading: "General education", text: "Required general education: ENG 101, ENG 210 and PHIL 220, plus two social science or humanities courses." },
    ],
  },
  {
    docId: "ADD", title: "Catalog Addendum - Spring 2027 Updates", kind: "addendum", effective: "2026-11-20",
    source: "NIT Registrar - Catalog Addendum issued 20 November 2026",
    sections: [
      { heading: "CS 340 prerequisite change", text: "Effective Spring 2027, CS 340 Machine Learning requires MATH 210 Probability and Statistics in addition to CS 220 and MATH 220. This supersedes the prerequisite listed in the 2026-27 catalog. Students without MATH 210 will be administratively dropped.", facts: [{ type: "prereq_add", course: "CS 340", prereq: "MATH 210", effective: "2026-11-20" }] },
      { heading: "Section cancellation: CS 345-02", text: "Section CS345-02 (TR 09:30-10:45) of CS 345 Artificial Intelligence is cancelled for Spring 2027 due to faculty leave. Students should register for CS345-01.", facts: [{ type: "section_cancelled", section: "CS345-02", effective: "2026-11-20" }] },
      { heading: "New hybrid option for CS 360", text: "CS360-02 will be delivered in hybrid mode, with Thursday sessions online." },
    ],
  },
  {
    docId: "ADV", title: "Advising Guide: Course Sequencing and Workload", kind: "advising", effective: "2026-08-15",
    source: "NIT Advising Center - Course Sequencing Guide",
    sections: [
      { heading: "Recommended sequence", text: "Typical sequence: first year CS 101, CS 102, MATH 120, MATH 130, MATH 150, ENG 101. Second year CS 210, CS 220, CS 230, MATH 210, MATH 220. Third and fourth years: CS 310, electives, tracks and capstone." },
      { heading: "Workload guidance", text: "Advisors recommend keeping estimated weekly workload under 50 hours. Avoid taking CS 310 Operating Systems and CS 220 Algorithms in the same semester unless your GPA is 3.5 or higher, because both are among the most demanding courses in the program." },
      { heading: "Preparing for AI and machine learning", text: "Students interested in artificial intelligence should complete MATH 210 and MATH 220 early, then take CS 345 and CS 340. CS 410 Deep Learning and CS 420 Natural Language Processing build on CS 340. CS 490 AI Ethics complements technical AI courses." },
      { heading: "Preparing for security", text: "Students interested in cybersecurity should take CS 330 Computer Networks and CS 350 Computer Security, followed by CS 450 Applied Cryptography." },
      { heading: "Balancing a semester", text: "A balanced semester mixes two or three technical courses with a general-education course. Students who work part-time should consider 12-13 credits." },
    ],
  },
  {
    docId: "FAQ", title: "Registrar FAQ", kind: "policy", effective: "2026-09-01",
    source: "NIT Registrar - Frequently Asked Questions",
    sections: [
      { heading: "How do I register?", text: "Registration is completed in the NIT Student Portal during your registration window. Your advisor must release your advising hold first. CoursePilot can prepare and submit a registration request on your behalf only after you approve it." },
      { heading: "Can I take a course without the prerequisite?", text: "Only with an approved prerequisite waiver petition signed by the instructor. Contact the department office." },
      { heading: "What happens if a section is full?", text: "Join the waitlist (maximum two waitlisted sections) or choose another section. Seats are released during the first week of classes." },
      { heading: "How is GPA calculated?", text: "GPA is the credit-weighted average of grade points: A = 4.0, A- = 3.7, B+ = 3.3, B = 3.0, B- = 2.7, C+ = 2.3, C = 2.0, C- = 1.7, D = 1.0, F = 0.0." },
    ],
  },
];

export function buildDocChunks(): DocChunk[] {
  const chunks: DocChunk[] = [];
  for (const d of DOCUMENTS) {
    d.sections.forEach((sec, i) => {
      chunks.push({
        id: `${d.docId}-${i + 1}`,
        docId: d.docId,
        docTitle: d.title,
        section: sec.heading,
        text: sec.text,
        source: d.source,
        effective: d.effective,
        kind: d.kind,
        facts: sec.facts,
      });
    });
  }
  return chunks;
}
