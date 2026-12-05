import jwt, { type JwtPayload } from "jsonwebtoken";

// Interim: long-lived session until a refresh-token flow exists.
const ACCESS_TOKEN_EXPIRY = "7d" as const;

export interface AccessTokenPayload extends JwtPayload {
  userId: string;
}

// Retrieve and validate the secret
function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }

  return secret;
}

export function generateAccessToken(userId: string): string {
  return jwt.sign(
    { userId },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: ACCESS_TOKEN_EXPIRY,
    }
  );
}

export function verifyAccessToken(
  token: string
): AccessTokenPayload {
  const payload = jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
  });

  if (
    typeof payload === "string" ||
    typeof payload.userId !== "string"
  ) {
    throw new Error("Invalid access token payload");
  }

  return {
    ...payload,
    userId: payload.userId,
  };
}
