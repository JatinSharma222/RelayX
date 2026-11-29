import { loginUser, registerUser } from "../services/auth.service";
import { generateAccessToken } from "../utils/jwt";
import {
  AUTH_COOKIE_NAME,
  authCookieOptions,
} from "../config/cookie";
import type { Request, Response, NextFunction } from "express";

export async function signup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await registerUser(req.body);

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      user,
    });
  } catch (error) {
    next(error);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await loginUser(req.body);

    const token = generateAccessToken(user.id);

    res.cookie(
      AUTH_COOKIE_NAME,
      token,
      authCookieOptions
    );

    res.status(200).json({
      success: true,
      message: "Login successful",
      user,
    });
  } catch (error) {
    next(error);
  }
}

