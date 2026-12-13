import OpenAI from "openai";
import dotenv from "dotenv";
dotenv.config();

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
});

const MODEL = () => process.env.GROQ_MODEL || "openai/gpt-oss-120b";

/* ------------------------------------------------------------------ */
/* Level-aware rules                                                   */
/* ------------------------------------------------------------------ */

const LEVEL_RULES = {
  fresher: `The candidate is a FRESHER (no work experience, recent graduate or self-taught).
- Ask only fundamentals: definitions, core concepts, "what is / what does / what is the difference between", simple code reading.
- Do NOT ask about production systems, scaling, performance tuning, profiling, architecture, caching headers, CI/CD or leading a team.
- Every question must be answerable in 2-4 sentences by someone who studied the basics.
- Behavioral questions should be about college projects, learning, or teamwork in class.
- Common, classic interview questions are GOOD here. Do not avoid them.`,

  junior: `The candidate is a JUNIOR (0-2 years of experience).
- Ask practical, everyday questions: how to use a feature, common bugs, differences between similar tools, basic best practices.
- Avoid system design, scaling, advanced optimization and deep internals.
- Common questions are fine.`,

  mid: `The candidate is MID-LEVEL (2-5 years of experience).
- Ask practical scenario questions that involve some tradeoffs.
- Nothing that requires staff-level architecture experience.`,

  senior: `The candidate is SENIOR (5+ years of experience).
- Ask scenario-based questions about design tradeoffs, scaling, ownership, and mentoring.
- Avoid clichéd questions.`,
};

const ANGLES_BY_LEVEL = {
  fresher: [
    "a basic definition or core concept",
    "the difference between two commonly confused concepts",
    "a simple syntax or small code-reading question",
    "what a common tool or feature is used for",
    "a simple 'what happens when...' question",
    "a project or learning experience from college or self-study",
    "why they chose this career path or technology",
  ],
  junior: [
    "a small bug they might hit in everyday work",
    "how to use a common feature correctly",
    "the difference between two similar approaches",
    "a simple task they were given and how they completed it",
    "asking for help or learning something new on the job",
    "a basic best practice (naming, structure, error handling)",
  ],
  mid: [
    "debugging an issue in a real project",
    "a design tradeoff between two approaches",
    "a disagreement with a teammate",
    "performance of a feature they built",
    "prioritizing under a deadline",
  ],
  senior: [
    "debugging a tricky production issue",
    "an architecture tradeoff decision",
    "performance or scaling under load",
    "a mistake they made and what they learned",
    "mentoring or collaborating across teams",
    "handling ambiguous or incomplete requirements",
  ],
};

const DIFFICULTY_RULES = {
  easy: "EASY means the simplest tier for this level: one concept, one short answer, no multi-step scenarios.",
  medium: "MEDIUM means a practical question that needs a short explanation or a small example.",
  hard: "HARD means a deeper question that needs reasoning and tradeoffs, but still appropriate to the candidate's level.",
};

const CATEGORY_RULES = `Category definitions (label each question correctly):
- technical: tests knowledge or hands-on skill (concepts, code, tools).
- behavioral: asks about a PAST experience ("Tell me about a time...").
- situational: a hypothetical work problem ("What would you do if...").
- general: motivation, goals, culture fit, background.
Do not label a hypothetical scenario as technical, and do not label a definition as situational.`;

const COVERAGE_RULE = `Spread the questions across DIFFERENT areas of this role's skill set (for example, for a full-stack role: frontend, backend, database, APIs, tooling). Ask at most one question per sub-topic. Do not make most questions about the same theme.`;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const levelKey = (experienceLevel = "junior") => {
  const k = String(experienceLevel).toLowerCase().trim();
  return LEVEL_RULES[k] ? k : "junior";
};

const pickRandomAngles = (key, count = 3) =>
  [...ANGLES_BY_LEVEL[key]].sort(() => Math.random() - 0.5).slice(0, count);

const VALID_CATEGORIES = ["technical", "behavioral", "situational", "general"];
const VALID_DIFFICULTIES = ["easy", "medium", "hard"];

// Extracts the first JSON object from a model reply, ignoring markdown fences
function parseJsonObject(raw) {
  const text = String(raw || "").replace(/```json|```/g, "");
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("No JSON object found in AI response");
  try {
    return JSON.parse(match[0]);
  } catch (err) {
    throw new Error("Failed to parse AI response as JSON: " + err.message);
  }
}

// Turns "category|difficulty|question" lines into clean objects
function parsePipeLines(raw, { allowedCategories = VALID_CATEGORIES } = {}) {
  return String(raw || "")
    .split("\n")
    .map((line) => line.trim().replace(/^[-*\d.)\s]+/, ""))
    .filter((line) => line.includes("|"))
    .map((line) => {
      const parts = line.split("|");
      if (parts.length < 3) return null;
      const [category, difficulty, ...rest] = parts;
      const question = rest.join("|").trim();
      const cat = category.trim().toLowerCase();
      const diff = difficulty.trim().toLowerCase();
      if (!question) return null;
      return {
        category: allowedCategories.includes(cat) ? cat : allowedCategories[0],
        difficulty: VALID_DIFFICULTIES.includes(diff) ? diff : "medium",
        question,
      };
    })
    .filter(Boolean);
}

const difficultyLineFor = (difficulty) =>
  difficulty === "mixed"
    ? "Vary difficulty across easy, medium and hard, but keep every question appropriate for the candidate's level."
    : `All questions must be ${difficulty} difficulty. ${DIFFICULTY_RULES[difficulty] || ""}`;

const PIPE_FORMAT_RULES = `Output ONLY plain text, one question per line, in EXACTLY this format with pipe separators:
category|difficulty|question text here

Rules:
- category must be exactly one of: technical, behavioral, situational, general
- difficulty must be exactly one of: easy, medium, hard
- No numbering, no brackets, no markdown, no extra commentary.
- Keep each question under 25 words, simple and clearly worded.`;

/* ------------------------------------------------------------------ */
/* 1. Generate questions as JSON (non-streaming)                       */
/* ------------------------------------------------------------------ */

export async function generateInterviewQuestions({
  role,
  experienceLevel,
  topics = [],
  numQuestions = 10,
  difficulty = "mixed",
  categories = VALID_CATEGORIES,
  excludeQuestions = [],
}) {
  const key = levelKey(experienceLevel);
  const topicsLine = topics.length ? `Focus especially on: ${topics.join(", ")}.` : "";
  const angleLine = `For variety, you may draw on: ${pickRandomAngles(key).join("; ")}.`;
  const excludeLine = excludeQuestions.length
    ? `Do NOT repeat or closely resemble these previously used questions: ${excludeQuestions.join(" | ")}`
    : "";

  const systemPrompt = `You are an interviewer hiring for "${role}" positions.
${LEVEL_RULES[key]}

${CATEGORY_RULES}

${COVERAGE_RULE}

Always respond with ONLY valid JSON, no markdown, no commentary.`;

  const userPrompt = `Generate exactly ${numQuestions} interview questions for a "${role}" candidate at ${experienceLevel} level.
Only use these categories: ${categories.join(", ")}.
${difficultyLineFor(difficulty)}
${topicsLine}
${angleLine}
${excludeLine}

Respond with ONLY this JSON:
{
  "questions": [
    {
      "question": "string (under 25 words)",
      "category": "technical | behavioral | situational | general",
      "difficulty": "easy | medium | hard",
      "idealAnswerNotes": "what a strong answer should cover for THIS question, appropriate to the level"
    }
  ]
}`;

  const response = await groq.chat.completions.create({
    model: MODEL(),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.7,
    max_tokens: Math.max(2048, numQuestions * 250),
  });

  const parsed = parseJsonObject(response.choices[0].message.content);
  if (!Array.isArray(parsed.questions)) {
    throw new Error("AI response missing 'questions' array");
  }
  return parsed.questions;
}

/* ------------------------------------------------------------------ */
/* 2. Stream questions over SSE                                        */
/* ------------------------------------------------------------------ */

export async function streamInterviewQuestions(
  {
    role,
    experienceLevel,
    topics = [],
    numQuestions = 5,
    difficulty = "mixed",
    categories = VALID_CATEGORIES,
    excludeQuestions = [],
  },
  res
) {
  const key = levelKey(experienceLevel);
  const topicsLine = topics.length ? `Focus especially on: ${topics.join(", ")}.` : "";
  const categoryLine = `Only generate questions from these categories: ${categories.join(", ")}.`;
  const angleLine = `For variety, you may draw on: ${pickRandomAngles(key).join("; ")}.`;
  const excludeLine = excludeQuestions.length
    ? `Do NOT repeat or closely resemble these previously used questions:\n${excludeQuestions.join("\n")}`
    : "";

  const systemPrompt = `You are an interviewer hiring for "${role}" positions.
${LEVEL_RULES[key]}

${CATEGORY_RULES}

${COVERAGE_RULE}

${PIPE_FORMAT_RULES}`;

  const userPrompt = `Generate exactly ${numQuestions} interview questions for role: "${role}", experience level: ${experienceLevel}.
${categoryLine}
${difficultyLineFor(difficulty)}
${topicsLine}
${angleLine}
${excludeLine}
Write all ${numQuestions} questions completely.`;

  // Open the SSE connection first so the client sees it immediately
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  let clientGone = false;
  res.on("close", () => {
    clientGone = true;
  });

  const send = (obj) => {
    if (!clientGone) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  // Keeps Render's proxy from closing the connection while the model starts up
  const heartbeat = setInterval(() => {
    if (!clientGone) res.write(": ping\n\n");
  }, 15000);

  let fullText = "";

  try {
    // Generous headroom: reasoning models spend tokens before the answer
    const maxTokens = Math.max(2048, numQuestions * 200);

    const stream = await groq.chat.completions.create({
      model: MODEL(),
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.7,
      max_tokens: maxTokens,
      stream: true,
    });

    for await (const chunk of stream) {
      if (clientGone) break;
      const token = chunk.choices[0]?.delta?.content || "";
      if (token) {
        fullText += token;
        send({ token });
      }
    }

    send({ done: true, fullText });
  } catch (err) {
    console.error("streamInterviewQuestions error:", err.message);
    send({ error: "Failed to generate questions. Please try again." });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }

  return fullText;
}

/* ------------------------------------------------------------------ */
/* 3. Evaluate a candidate's answer                                    */
/* ------------------------------------------------------------------ */

export async function evaluateAnswer({
  question,
  idealAnswerNotes,
  userAnswer,
  role,
  experienceLevel,
}) {
  const key = levelKey(experienceLevel);

  const systemPrompt = `You are an interviewer giving honest, constructive feedback on a candidate's answer.
The candidate's level is: ${experienceLevel}. Judge the answer against what is reasonable for THAT level, not against an expert.
${key === "fresher" || key === "junior" ? "Be encouraging but honest. A correct basic answer deserves a good score even if it is short." : ""}
Be specific and reference what they actually said. Do not be generically positive: point out real gaps and real strengths.
Always respond with ONLY valid JSON, no markdown, no commentary.`;

  const userPrompt = `Role: ${role} (${experienceLevel} level)
Question asked: "${question}"
What a strong answer should cover: ${idealAnswerNotes || "general competence in this area"}
Candidate's actual answer: "${userAnswer}"

Evaluate this answer and respond with ONLY this JSON:
{
  "score": <integer 1-10>,
  "strengths": ["specific thing they did well"],
  "gaps": ["specific thing missing or weak"],
  "improvedAnswerExample": "a short example of how a stronger answer could be phrased, at the candidate's level",
  "overallFeedback": "2-3 sentence direct summary, like a real interviewer would give"
}`;

  const response = await groq.chat.completions.create({
    model: MODEL(),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.4,
    max_tokens: 1500,
  });

  const result = parseJsonObject(response.choices[0].message.content);

  // normalize so the frontend never breaks on a missing field
  const score = Math.min(10, Math.max(1, Math.round(Number(result.score) || 1)));
  return {
    score,
    strengths: Array.isArray(result.strengths) ? result.strengths : [],
    gaps: Array.isArray(result.gaps) ? result.gaps : [],
    improvedAnswerExample: result.improvedAnswerExample || "",
    overallFeedback: result.overallFeedback || "",
  };
}

/* ------------------------------------------------------------------ */
/* 4. Model answer                                                     */
/* ------------------------------------------------------------------ */

export async function generateModelAnswer({ question, role, experienceLevel }) {
  const key = levelKey(experienceLevel);
  const depth =
    key === "fresher"
      ? "Keep it simple and beginner-friendly, 2-4 sentences, using plain language and one small example if useful."
      : key === "junior"
      ? "Keep it practical, 3-4 sentences, with a short example."
      : "3-6 sentences, specific, with real examples or tradeoffs where relevant.";

  const systemPrompt = `You are a strong, well-prepared ${role} candidate at ${experienceLevel} level answering an interview question.
Answer the way such a candidate actually would in a real interview: confident, clear and specific, not textbook-perfect.
${depth}
Always respond with ONLY valid JSON, no markdown, no commentary.`;

  const userPrompt = `Question: "${question}"

Respond with ONLY this JSON:
{
  "modelAnswer": "a realistic, strong spoken-style answer",
  "keyPoints": ["short bullet of a key point covered"]
}`;

  const response = await groq.chat.completions.create({
    model: MODEL(),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.5,
    max_tokens: 1200,
  });

  const result = parseJsonObject(response.choices[0].message.content);
  return {
    modelAnswer: result.modelAnswer || "",
    keyPoints: Array.isArray(result.keyPoints) ? result.keyPoints : [],
  };
}

/* ------------------------------------------------------------------ */
/* 5. Generate extra questions ("generate more")                       */
/* ------------------------------------------------------------------ */

export async function generateExtraQuestions({
  role,
  experienceLevel,
  difficulty = "mixed",
  categories = VALID_CATEGORIES,
  count = 3,
  existingQuestions = [],
}) {
  const key = levelKey(experienceLevel);
  const existingList = existingQuestions
    .map((q) => (typeof q === "string" ? q : q.question))
    .filter(Boolean)
    .join(" | ");

  const systemPrompt = `You are an interviewer hiring for "${role}" positions.
${LEVEL_RULES[key]}

${CATEGORY_RULES}

${COVERAGE_RULE}

${PIPE_FORMAT_RULES}`;

  const userPrompt = `Generate exactly ${count} NEW interview questions for role: "${role}", experience level: ${experienceLevel}.
Only use these categories: ${categories.join(", ")}.
${difficultyLineFor(difficulty)}
Cover different topics from these already-used questions, and do not repeat or closely resemble them: ${existingList || "none"}`;

  const response = await groq.chat.completions.create({
    model: MODEL(),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.7,
    max_tokens: Math.max(1024, count * 200),
  });

  return parsePipeLines(response.choices[0].message.content, {
    allowedCategories: categories.length ? categories : VALID_CATEGORIES,
  });
}
