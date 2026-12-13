import express from 'express';
import cors from 'cors';
import authRoutes from './src/routes/authRoutes.js';
import interviewRoutes from './src/routes/interviewRoutes.js'; // your questions router
import answerRoutes from './src/routes/answerRoutes.js';

const app = express();

const FRONTEND_URL = "https://interview-prep-ai-nishika-singh.vercel.app";

const allowedOrigins = [
  FRONTEND_URL,
];

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error("CORS blocked: " + origin));
  },
  credentials: true,
}));

app.use(express.json());

// Root: send visitors to the frontend
app.get('/', (req, res) => res.redirect(FRONTEND_URL));

// Health check for Render (set Health Check Path to /health in Render settings)
app.get('/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/questions', interviewRoutes);
app.use('/api/answers', answerRoutes);

// 404 handler must be LAST
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

export default app;
