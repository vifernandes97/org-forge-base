// Nomes das tabelas e colunas dos plugins jwt e mcp/oauth-provider no schema
// app_auth, em snake_case como o resto (db/10_app_auth.sql, db/73_oauth_mcp.sql).
// Gerado a partir de getAuthTables(auth.options) do Better Auth 1.7.28: ao
// subir a versão, gerar de novo e comparar (campo novo sem mapa vira coluna
// camelCase que não existe).

export const esquemaJwt = {
  jwks: {
    modelName: 'jwks',
    fields: {
      publicKey: 'public_key',
      privateKey: 'private_key',
      createdAt: 'created_at',
      expiresAt: 'expires_at',
    },
  },
} as const;

export const esquemaOauth = {
  oauthClient: {
    modelName: 'oauth_client',
    fields: {
      clientId: 'client_id',
      clientSecret: 'client_secret',
      clientDiscoveryId: 'client_discovery_id',
      skipConsent: 'skip_consent',
      enableEndSession: 'enable_end_session',
      subjectType: 'subject_type',
      clientCredentialsScopes: 'client_credentials_scopes',
      userId: 'user_id',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      softwareId: 'software_id',
      softwareVersion: 'software_version',
      softwareStatement: 'software_statement',
      redirectUris: 'redirect_uris',
      postLogoutRedirectUris: 'post_logout_redirect_uris',
      backchannelLogoutUri: 'backchannel_logout_uri',
      backchannelLogoutSessionRequired: 'backchannel_logout_session_required',
      tokenEndpointAuthMethod: 'token_endpoint_auth_method',
      applicationType: 'application_type',
      jwksUri: 'jwks_uri',
      grantTypes: 'grant_types',
      responseTypes: 'response_types',
      requirePKCE: 'require_pkce',
      dpopBoundAccessTokens: 'dpop_bound_access_tokens',
      referenceId: 'reference_id',
    },
  },
  oauthResource: {
    modelName: 'oauth_resource',
    fields: {
      accessTokenTtl: 'access_token_ttl',
      refreshTokenTtl: 'refresh_token_ttl',
      signingAlgorithm: 'signing_algorithm',
      signingKeyId: 'signing_key_id',
      allowedScopes: 'allowed_scopes',
      customClaims: 'custom_claims',
      dpopBoundAccessTokensRequired: 'dpop_bound_access_tokens_required',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      policyVersion: 'policy_version',
    },
  },
  oauthClientResource: {
    modelName: 'oauth_client_resource',
    fields: {
      clientId: 'client_id',
      resourceId: 'resource_id',
      createdAt: 'created_at',
    },
  },
  oauthRefreshToken: {
    modelName: 'oauth_refresh_token',
    fields: {
      clientId: 'client_id',
      sessionId: 'session_id',
      userId: 'user_id',
      referenceId: 'reference_id',
      authorizationCodeId: 'authorization_code_id',
      requestedUserInfoClaims: 'requested_user_info_claims',
      expiresAt: 'expires_at',
      createdAt: 'created_at',
      rotatedAt: 'rotated_at',
      rotationReplayResponse: 'rotation_replay_response',
      rotationReplayExpiresAt: 'rotation_replay_expires_at',
      authTime: 'auth_time',
    },
  },
  oauthAccessToken: {
    modelName: 'oauth_access_token',
    fields: {
      clientId: 'client_id',
      sessionId: 'session_id',
      userId: 'user_id',
      referenceId: 'reference_id',
      authorizationCodeId: 'authorization_code_id',
      requestedUserInfoClaims: 'requested_user_info_claims',
      refreshId: 'refresh_id',
      expiresAt: 'expires_at',
      createdAt: 'created_at',
    },
  },
  oauthConsent: {
    modelName: 'oauth_consent',
    fields: {
      clientId: 'client_id',
      userId: 'user_id',
      referenceId: 'reference_id',
      requestedUserInfoClaims: 'requested_user_info_claims',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
  },
  oauthClientAssertion: {
    modelName: 'oauth_client_assertion',
    fields: {
      expiresAt: 'expires_at',
    },
  },
} as const;
