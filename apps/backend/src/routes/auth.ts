import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import {
  clearSessionCookie,
  hashPassword,
  resolveAuthenticatedUser,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';

const SignupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128),
});

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const authRouter = Router();

authRouter.post(
  '/signup',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email, password } = SignupSchema.parse(req.body);
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        throw new HttpError(409, 'An account with this email already exists');
      }

      const passwordHash = hashPassword(password);
      const created = await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
        },
        select: {
          id: true,
          name: true,
          email: true,
        },
      });

      const token = signSessionToken(created);
      setSessionCookie(res, token);
      res.status(201).json({
        success: true,
        data: {
          user: created,
          token,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  '/login',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = LoginSchema.parse(req.body);
      const userRecord = await prisma.user.findUnique({ where: { email } });
      if (!userRecord || !verifyPassword(password, userRecord.passwordHash)) {
        throw new HttpError(401, 'Invalid email or password');
      }

      const user = {
        id: userRecord.id,
        name: userRecord.name,
        email: userRecord.email,
      };
      const token = signSessionToken(user);
      setSessionCookie(res, token);
      res.json({
        success: true,
        data: {
          user,
          token,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post('/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.json({
    success: true,
    data: { loggedOut: true },
  });
});

authRouter.get(
  '/me',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await resolveAuthenticatedUser(req);
      if (!user) {
        throw new HttpError(401, 'Not authenticated');
      }
      res.json({
        success: true,
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }
);
