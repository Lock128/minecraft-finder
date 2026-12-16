import { Construct } from 'constructs';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import { Duration } from 'aws-cdk-lib';
import { CachingConfig } from '../types/config';

/**
 * Properties for the CloudFront distribution construct
 */
export interface CloudFrontDistributionConstructProps {
  /** S3 bucket to serve content from */
  s3Bucket: s3.Bucket;
  /** Caching configuration */
  cachingConfig: CachingConfig;
  /** Custom domain names (optional) */
  domainNames?: string[];
  /** ACM certificate ARN for custom domain (optional) */
  certificateArn?: string;
  /** Environment name for resource naming */
  environment: string;
  /** Additional tags to apply to resources */
  tags?: Record<string, string>;
}

/**
 * CloudFront distribution construct for Flutter web application hosting
 * 
 * This construct creates a CloudFront distribution with:
 * - Origin Access Control (OAC) for secure S3 access
 * - Optimized caching behaviors for Flutter web assets
 * - Security headers and HTTPS redirect policies
 * - Error pages configured for SPA routing (unknown paths return a real 404 via /404.html)
 * - Custom domain support with SSL certificate
 */
export class CloudFrontDistributionConstruct extends Construct {
  /** The CloudFront distribution instance */
  public readonly distribution: cloudfront.Distribution;
  
  /** The Origin Access Control for S3 access */
  public readonly originAccessControl: cloudfront.S3OriginAccessControl;
  
  /** The distribution domain name */
  public readonly distributionDomainName: string;
  
  /** The distribution ID */
  public readonly distributionId: string;

  constructor(scope: Construct, id: string, props: CloudFrontDistributionConstructProps) {
    super(scope, id);

    const { s3Bucket, cachingConfig, domainNames, certificateArn, environment, tags = {} } = props;

    // Create Origin Access Control (OAC) - modern replacement for OAI
    this.originAccessControl = new cloudfront.S3OriginAccessControl(this, 'OriginAccessControl', {
      description: `OAC for ${s3Bucket.bucketName}`,
    });

    // Create S3 origin with OAC (manual configuration to avoid automatic bucket policy)
    // Use the bucket's regional domain name directly to avoid website endpoint
    const s3Origin = new origins.HttpOrigin(s3Bucket.bucketRegionalDomainName, {
      protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
    });

    // Create cache behaviors optimized for Flutter web assets
    const cacheBehaviors = this.createCacheBehaviors(cachingConfig, s3Origin);

    // Create error responses for SPA routing
    const errorResponses = this.createErrorResponses();

    // Create security headers response policy
    const responseHeadersPolicy = this.createResponseHeadersPolicy();

    // Create the CloudFront distribution
    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      // Origin configuration
      defaultBehavior: {
        origin: s3Origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: this.createDefaultCachePolicy(cachingConfig),
        responseHeadersPolicy,
        compress: true,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
        functionAssociations: [
          {
            function: this.createDirectoryIndexFunction(),
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      
      // Additional cache behaviors for different asset types
      additionalBehaviors: cacheBehaviors,
      
      // Custom domain configuration
      domainNames,
      certificate: certificateArn ? acm.Certificate.fromCertificateArn(
        this, 
        'Certificate', 
        certificateArn
      ) : undefined,
      
      // Error page configuration for SPA routing
      errorResponses,
      
      // Default root object
      defaultRootObject: 'index.html',
      
      // Enable IPv6
      enableIpv6: true,
      
      // Price class for cost optimization
      priceClass: this.getPriceClass(environment),
      
      // Enable logging in production
      enableLogging: environment === 'prod',
      logBucket: environment === 'prod' ? this.createLogBucket() : undefined,
      logFilePrefix: environment === 'prod' ? 'cloudfront-logs/' : undefined,
      
      // HTTP version
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      
      // Comment for identification
      comment: `CloudFront distribution for Flutter web app - ${environment}`,
    });

    // Store distribution properties
    this.distributionDomainName = this.distribution.distributionDomainName;
    this.distributionId = this.distribution.distributionId;

    // Note: S3 bucket access is granted via Origin Access Control (OAC)
    // The bucket policy will be handled separately to avoid circular dependencies

    // Apply tags
    this.applyTags(tags);
  }

  /**
   * Creates cache behaviors optimized for different Flutter web asset types
   */
  private createCacheBehaviors(cachingConfig: CachingConfig, s3Origin: cloudfront.IOrigin): Record<string, cloudfront.BehaviorOptions> {
    const behaviors: Record<string, cloudfront.BehaviorOptions> = {};

    // Policies are created once and shared across behaviors
    const staticPolicy = this.createStaticAssetsCachePolicy(cachingConfig);
    const serviceWorkerPolicy = this.createServiceWorkerCachePolicy();
    const manifestPolicy = this.createManifestCachePolicy(cachingConfig);

    // Static assets (JS, CSS, images, fonts) - long cache
    behaviors['/assets/*'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: staticPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    // Flutter web specific assets
    behaviors['/flutter_service_worker.js'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: serviceWorkerPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    // Manifest and other metadata files
    behaviors['/manifest.json'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: manifestPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    // Flutter app is served under /app/ (landing page lives at the root)
    behaviors['/app/assets/*'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: staticPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    behaviors['/app/flutter_service_worker.js'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: serviceWorkerPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    behaviors['/app/manifest.json'] = {
      origin: s3Origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: manifestPolicy,
      compress: true,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
    };

    // Crawler files: short cache so updates are picked up quickly
    for (const crawlerFile of ['/robots.txt', '/sitemap.xml', '/llms.txt']) {
      behaviors[crawlerFile] = {
        origin: s3Origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: manifestPolicy,
        compress: true,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
      };
    }

    return behaviors;
  }

  /**
   * Creates error responses for SPA routing
   */
  private createErrorResponses(): cloudfront.ErrorResponse[] {
    // The Flutter app uses hash routes, so no SPA fallback is needed.
    // Unknown paths must return a real 404 so crawlers do not index soft-404s.
    return [
      {
        httpStatus: 404,
        responseHttpStatus: 404,
        responsePagePath: '/404.html',
        ttl: Duration.seconds(300),
      },
      {
        // S3 returns 403 for non-existent keys when ListBucket is not granted
        httpStatus: 403,
        responseHttpStatus: 404,
        responsePagePath: '/404.html',
        ttl: Duration.seconds(300),
      },
    ];
  }

  /**
   * Viewer-request function mapping directory URLs (/app/, /privacy) to their index.html
   */
  private createDirectoryIndexFunction(): cloudfront.Function {
    return new cloudfront.Function(this, 'DirectoryIndexFunction', {
      comment: 'Rewrite directory URLs to index.html',
      code: cloudfront.FunctionCode.fromInline(`function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else if (uri.indexOf('.', uri.lastIndexOf('/')) === -1) {
    request.uri = uri + '/index.html';
  }
  return request;
}`),
    });
  }

  /**
   * Creates comprehensive response headers policy for security hardening
   */
  private createResponseHeadersPolicy(): cloudfront.ResponseHeadersPolicy {
    return new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeadersPolicy', {
      comment: 'Security headers for Flutter web app',
      
      // Security headers following OWASP best practices
      securityHeadersBehavior: {
        // Content Type Options - Prevent MIME type sniffing
        contentTypeOptions: {
          override: true,
        },
        
        // Frame Options - Prevent clickjacking attacks
        frameOptions: {
          frameOption: cloudfront.HeadersFrameOption.DENY,
          override: true,
        },
        
        // Referrer Policy - Control referrer information
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        
        // Content Security Policy - Prevent XSS and injection attacks
        contentSecurityPolicy: {
          contentSecurityPolicy: this.createContentSecurityPolicy(),
          override: true,
        },

        // X-XSS-Protection - Legacy XSS protection (for older browsers)
        xssProtection: {
          protection: true,
          modeBlock: true,
          override: true,
        },

        // Strict Transport Security (HSTS) - Force HTTPS
        strictTransportSecurity: {
          accessControlMaxAge: Duration.seconds(31536000), // 1 year
          includeSubdomains: true,
          preload: true,
          override: true,
        },
      },
      
      // Enhanced custom headers for comprehensive security
      customHeadersBehavior: {
        customHeaders: [
          // Permissions Policy - Control browser features
          {
            header: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), ambient-light-sensor=()',
            override: true,
          },
          
          // Cross-Origin Embedder Policy - Isolate the origin
          {
            header: 'Cross-Origin-Embedder-Policy',
            value: 'require-corp',
            override: true,
          },
          
          // Cross-Origin Opener Policy - Prevent cross-origin attacks
          {
            header: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
            override: true,
          },
          
          // Cross-Origin Resource Policy - Control cross-origin requests
          {
            header: 'Cross-Origin-Resource-Policy',
            value: 'same-origin',
            override: true,
          },
          
          // Cache control for HTML files
          {
            header: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
            override: false,
          },
        ],
      },
      
      // Server identification removal
      removeHeaders: ['Server'],

      // Note: CORS configuration can be added separately if needed
    });
  }

  /**
   * Creates a comprehensive Content Security Policy for Flutter web apps
   */
  private createContentSecurityPolicy(): string {
    const cspDirectives = [
      // Default source - restrict to self
      "default-src 'self'",
      
      // Script sources - self covers external /consent.js; inline/eval required for Flutter
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
      
      // Style sources - allow self and inline styles (required for Flutter)
      "style-src 'self' 'unsafe-inline' fonts.googleapis.com",
      
      // Font sources - allow self and Google Fonts
      "font-src 'self' fonts.gstatic.com data:",
      
      // Image sources - allow self, data URLs, and blob URLs
      "img-src 'self' data: blob:",
      
      // Connect sources - allow self for API calls
      "connect-src 'self' https:",
      
      // Media sources - restrict to self
      "media-src 'self'",
      
      // Object sources - block all plugins
      "object-src 'none'",
      
      // Base URI - restrict to self
      "base-uri 'self'",
      
      // Form action - restrict to self
      "form-action 'self'",
      
      // Frame ancestors - prevent embedding (clickjacking protection)
      "frame-ancestors 'none'",
      
      // Frame sources - block all frames
      "frame-src 'none'",
      
      // Worker sources - allow self and blob URLs (for service workers)
      "worker-src 'self' blob:",
      
      // Manifest source - allow self
      "manifest-src 'self'",
      
      // Upgrade insecure requests
      "upgrade-insecure-requests",
      
      // Block mixed content
      "block-all-mixed-content",
    ];

    return cspDirectives.join('; ');
  }

  /**
   * Gets allowed origins based on environment and configuration
   */
  private getAllowedOrigins(): string[] {
    const origins = ['https://localhost:*']; // For local development
    
    // Add custom domain if configured
    if (this.node.tryGetContext('domainName')) {
      origins.push(`https://${this.node.tryGetContext('domainName')}`);
    }
    
    // Add CloudFront domain
    origins.push(`https://${this.distributionDomainName}`);
    
    return origins;
  }

  /**
   * Creates default cache policy for HTML files
   */
  private createDefaultCachePolicy(cachingConfig: CachingConfig): cloudfront.CachePolicy {
    return new cloudfront.CachePolicy(this, 'DefaultCachePolicy', {
      comment: 'Cache policy for HTML files',
      defaultTtl: Duration.seconds(cachingConfig.htmlTtl),
      maxTtl: Duration.seconds(cachingConfig.maxTtl),
      minTtl: Duration.seconds(0),
      
      // Cache key configuration
      cachePolicyName: `html-cache-policy-${this.node.addr}`,
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
      
      // Query string and header configuration
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.allowList(
        'CloudFront-Viewer-Country',
        'CloudFront-Is-Mobile-Viewer',
        'CloudFront-Is-Tablet-Viewer',
        'CloudFront-Is-Desktop-Viewer'
      ),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
    });
  }

  /**
   * Creates cache policy for static assets (JS, CSS, images)
   */
  private createStaticAssetsCachePolicy(cachingConfig: CachingConfig): cloudfront.CachePolicy {
    return new cloudfront.CachePolicy(this, 'StaticAssetsCachePolicy', {
      comment: 'Cache policy for static assets',
      defaultTtl: Duration.seconds(cachingConfig.staticAssetsTtl),
      maxTtl: Duration.seconds(cachingConfig.maxTtl),
      minTtl: Duration.seconds(cachingConfig.staticAssetsTtl),
      
      cachePolicyName: `static-assets-cache-policy-${this.node.addr}`,
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
      
      // Static assets don't need query strings or headers for caching
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
    });
  }

  /**
   * Creates cache policy for service worker (should not be cached)
   */
  private createServiceWorkerCachePolicy(): cloudfront.CachePolicy {
    return new cloudfront.CachePolicy(this, 'ServiceWorkerCachePolicy', {
      comment: 'Cache policy for service worker (no cache)',
      defaultTtl: Duration.seconds(0),
      maxTtl: Duration.seconds(0),
      minTtl: Duration.seconds(0),
      
      cachePolicyName: `service-worker-cache-policy-${this.node.addr}`,
      // CloudFront rejects Accept-Encoding normalization when caching is disabled (all TTLs 0)
      enableAcceptEncodingGzip: false,
      enableAcceptEncodingBrotli: false,
      
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
    });
  }

  /**
   * Creates cache policy for manifest and metadata files
   */
  private createManifestCachePolicy(cachingConfig: CachingConfig): cloudfront.CachePolicy {
    return new cloudfront.CachePolicy(this, 'ManifestCachePolicy', {
      comment: 'Cache policy for manifest and metadata files',
      defaultTtl: Duration.seconds(cachingConfig.htmlTtl),
      maxTtl: Duration.seconds(cachingConfig.maxTtl),
      minTtl: Duration.seconds(0),
      
      cachePolicyName: `manifest-cache-policy-${this.node.addr}`,
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
      
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
    });
  }

  /**
   * Gets the appropriate price class based on environment
   */
  private getPriceClass(environment: string): cloudfront.PriceClass {
    switch (environment) {
      case 'prod':
        return cloudfront.PriceClass.PRICE_CLASS_ALL;
      case 'staging':
        return cloudfront.PriceClass.PRICE_CLASS_200;
      default:
        return cloudfront.PriceClass.PRICE_CLASS_100;
    }
  }

  /**
   * Creates a log bucket for CloudFront access logs (production only)
   */
  private createLogBucket(): s3.Bucket {
    return new s3.Bucket(this, 'LogBucket', {
      bucketName: `cloudfront-logs-${Date.now()}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [
        {
          id: 'DeleteOldLogs',
          enabled: true,
          expiration: Duration.days(90),
        },
      ],
    });
  }

  /**
   * Adds bucket policy for CloudFront Origin Access Control
   * This method should be called after the distribution is created to avoid circular dependencies
   */
  public addBucketPolicy(s3Bucket: s3.Bucket): void {
    const bucketPolicyStatement = new iam.PolicyStatement({
      sid: 'AllowCloudFrontServicePrincipal',
      effect: iam.Effect.ALLOW,
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
      actions: ['s3:GetObject'],
      resources: [`${s3Bucket.bucketArn}/*`],
      conditions: {
        StringEquals: {
          'AWS:SourceArn': `arn:aws:cloudfront::${this.node.tryGetContext('account') || process.env.CDK_DEFAULT_ACCOUNT}:distribution/${this.distribution.distributionId}`,
        },
      },
    });

    s3Bucket.addToResourcePolicy(bucketPolicyStatement);
  }

  /**
   * Gets the bucket policy statement for CloudFront Origin Access Control
   * This method returns the policy statement that should be added to the S3 bucket
   * after the CloudFront distribution is created to avoid circular dependencies
   */
  public getBucketPolicyStatement(s3BucketArn: string): iam.PolicyStatement {
    return new iam.PolicyStatement({
      sid: 'AllowCloudFrontServicePrincipal',
      effect: iam.Effect.ALLOW,
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
      actions: ['s3:GetObject'],
      resources: [`${s3BucketArn}/*`],
      conditions: {
        StringEquals: {
          'AWS:SourceArn': `arn:aws:cloudfront::${this.node.tryGetContext('account') || process.env.CDK_DEFAULT_ACCOUNT}:distribution/${this.distribution.distributionId}`,
        },
      },
    });
  }

  /**
   * Applies tags to the distribution
   */
  private applyTags(tags: Record<string, string>): void {
    Object.entries(tags).forEach(([key, value]) => {
      this.distribution.node.addMetadata(key, value);
    });

    // Add component-specific tags
    this.distribution.node.addMetadata('Component', 'CloudFrontDistribution');
    this.distribution.node.addMetadata('Purpose', 'FlutterWebHosting');
  }

  /**
   * Gets the CloudFront distribution URL
   */
  public get distributionUrl(): string {
    return `https://${this.distributionDomainName}`;
  }

  /**
   * Gets the custom domain URL (if configured)
   */
  public getCustomDomainUrl(domainName?: string): string | undefined {
    if (domainName) {
      return `https://${domainName}`;
    }
    return undefined;
  }

  /**
   * Creates a cache invalidation for the distribution
   * This method can be used in deployment scripts
   */
  public createInvalidation(paths: string[] = ['/*']): string {
    // This would typically be called from deployment scripts
    // Return the AWS CLI command for reference
    return `aws cloudfront create-invalidation --distribution-id ${this.distributionId} --paths ${paths.join(' ')}`;
  }
}