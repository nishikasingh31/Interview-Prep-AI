import express from 'express';
import cors from 'cors';
import authRoutes from './src/routes/authRoutes.js';
import interviewRoutes from './src/routes/interviewRoutes.js'; // your questions router
import answerRoutes from './src/routes/answerRoutes.js';       // adjust to your real filename

const app = express();

const allowedOrigins = [
  "https://interview-prep-ai-nishika-singh.vercel.app",
];

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error("CORS blocked: " + origin));
  },
  credentials: true,
}));

app.use(express.json());

app.get('/', (req, res) => {
  res.json({ success: true, message: 'Interview Prep API is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api/questions', interviewRoutes);  
app.use('/api/answers', answerRoutes);      

// JSON 404 that shows the exact path that failed
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

export default app;
