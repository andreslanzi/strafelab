declare module 'passport-steam' {
  import { Strategy as PassportStrategy } from 'passport'

  interface SteamStrategyOptions {
    returnURL: string
    realm: string
    apiKey: string
    /** Skip session-based OpenID association — required on stateless/PaaS deployments */
    stateless?: boolean
  }

  type VerifyCallback = (
    identifier: string,
    profile: any,
    done: (err: Error | null, user?: any) => void
  ) => void

  export class Strategy extends PassportStrategy {
    constructor(options: SteamStrategyOptions, verify: VerifyCallback)
    name: string
    authenticate(req: any, options?: any): void
  }
}
