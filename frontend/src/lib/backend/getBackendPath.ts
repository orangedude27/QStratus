export const getBackendPath = (path: string) => {
  const backendPath =
    (typeof window === "undefined" && process.env.INTERNAL_BACKEND_PATH) ||
    process.env.NEXT_PUBLIC_BACKEND_PATH ||
    "http://localhost:4000"

  return `${backendPath}${path}`
}
