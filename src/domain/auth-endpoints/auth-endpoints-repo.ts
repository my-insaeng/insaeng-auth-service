export interface AuthEndpointsRepo {
  handle(request: Request): Promise<Response>;
}
