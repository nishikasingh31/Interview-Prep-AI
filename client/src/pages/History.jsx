import { useEffect, useState } from "react";
import client from "../api/client";

// Always returns an array, whatever shape the backend sends
function toArray(body) {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return [];
  for (const key of ["sets", "data", "questionSets", "answers", "history", "items", "results"]) {
    if (Array.isArray(body[key])) return body[key];
    if (body[key] && typeof body[key] === "object") {
      const nested = toArray(body[key]);
      if (nested.length) return nested;
    }
  }
  return [];
}

export default function History() {
  const [sets, setSets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const { data } = await client.get("/api/questions/mine");
        console.log("History response:", data); // check the real shape here
        if (!cancelled) setSets(toArray(data));
      } catch (err) {
        if (cancelled) return;
        const status = err.response?.status;
        if (status === 429) setError("Too many requests. Please wait a few minutes and refresh.");
        else if (status === 401) setError("Session expired. Please log in again.");
        else setError(err.response?.data?.message || "Could not load history.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <p className="status-text">Loading history...</p>;
  if (error) return <p className="error-text">{error}</p>;
  if (!sets.length) {
    return <p className="status-text">No history yet. Generate some questions first.</p>;
  }

  return (
    <div className="history">
      <h1>History</h1>

      {sets.map((set, idx) => {
        const questions = Array.isArray(set?.questions) ? set.questions : [];
        return (
          <div key={set?._id || set?.id || idx} className="question-card">
            <h3>
              {set?.role || "Question set"}
              {set?.experienceLevel ? ` (${set.experienceLevel})` : ""}
            </h3>

            {set?.createdAt && (
              <p className="status-text">{new Date(set.createdAt).toLocaleString()}</p>
            )}

            {questions.length > 0 ? (
              <ol>
                {questions.map((q, i) => (
                  <li key={q?._id || i}>
                    {typeof q === "string" ? q : q?.question}
                  </li>
                ))}
              </ol>
            ) : (
              // fallback for items that are a single question/answer record
              <p>{set?.question || "No questions saved in this set."}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
