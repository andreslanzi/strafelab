import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { prisma } from '../lib/prisma'

export interface AuthRequest extends Request {
  userId?: string
  steamId?: string
  isAdmin?: boolean
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.token

  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' })
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as { userId: string; steamId: string }
    req.userId = payload.userId
    req.steamId = payload.steamId
    req.isAdmin = payload.steamId === process.env.ADMIN_STEAM_ID
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid token' })
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.isAdmin) {
    return res.status(403).json({ error: 'Admin only' })
  }
  next()
}

export function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const token = req.cookies?.token
  if (!token) return next()

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as { userId: string; steamId: string }
    req.userId = payload.userId
    req.steamId = payload.steamId
    req.isAdmin = payload.steamId === process.env.ADMIN_STEAM_ID
  } catch {
    // ignore invalid token
  }
  next()
}
