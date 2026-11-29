import "dotenv/config";
import app from "./app";

const PORT = Number(process.env.SERVER_PORT ?? 3000);

const server = app.listen(PORT, () => {
  console.log(`RelayX HTTP Server running on port ${PORT}`);
});
