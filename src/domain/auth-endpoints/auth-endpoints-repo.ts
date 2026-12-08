export interface AuthEndpointsRepo {
  forward(request: Request): Promise<Response>;
}
