console.log("Netlify GMI Proxy Server Started ✅");

// ✅ API Key 管理类
class APIKeyManager {
  private apiKeys: string[] = [];
  private currentIndex = 0;
  private keyUsageCount = new Map<string, number>();
  private keyLastUsed = new Map<string, number>();
  private loadError: string | null = null;

  constructor() {
    this.loadKeysFromEnv();
    this.logKeyStatus();
  }

  private loadKeysFromEnv(): void {
    const envSources = [
      'GMI_API_KEYS',
      'GMI_KEYS',
      'API_KEYS'
    ];

    console.log("🔍 开始加载环境变量...");
    
    envSources.forEach(envVar => {
      const value = Deno.env.get(envVar);
      console.log(`   ${envVar}: ${value ? `存在(${value.length}字符)` : '未设置'}`);
    });

    for (const envVar of envSources) {
      const keysStr = Deno.env.get(envVar);
      if (keysStr) {
        console.log(`📥 从 ${envVar} 读取到原始值长度: ${keysStr.length} 字符`);
        
        const cleanKeysStr = keysStr.replace(/^["']|["']$/g, '');
        console.log(`🧹 清理后的值长度: ${cleanKeysStr.length} 字符`);
        
        const keyArray = cleanKeysStr.split(',')
          .map(key => key.trim())
          .filter(key => key.length > 0);
          
        console.log(`📋 分割后的数组: ${keyArray.length} 个 keys`);
        
        for (let i = 0; i < keyArray.length; i++) {
          const key = keyArray[i];
          const isValid = this.isValidAPIKey(key);
          console.log(`🔑 Key ${i + 1} (${key.substring(0, 15)}...): ${isValid ? '✅ 有效' : '❌ 无效'}`);
          if (isValid) {
            this.apiKeys.push(key);
          }
        }
        
        if (this.apiKeys.length > 0) {
          console.log(`✅ 从 ${envVar} 成功加载 ${this.apiKeys.length} 个有效的 API keys`);
          break;
        } else {
          console.log(`⚠️ ${envVar} 中没有找到有效的 API keys`);
        }
      }
    }

    if (this.apiKeys.length === 0) {
      console.log("🔍 尝试加载索引格式的环境变量...");
      for (let i = 1; i <= 20; i++) {
        const envVar = `GMI_API_KEY_${i}`;
        const key = Deno.env.get(envVar);
        if (key && this.isValidAPIKey(key.trim())) {
          this.apiKeys.push(key.trim());
          console.log(`✅ 从 ${envVar} 加载有效 key`);
        }
      }
      if (this.apiKeys.length > 0) {
        console.log(`✅ 从索引格式加载了 ${this.apiKeys.length} 个 API keys`);
      }
    }

    if (this.apiKeys.length === 0) {
      this.loadError = 'No valid API keys found! Please check your environment variables.';
      console.error('❌ 没有找到有效的 API keys! 请检查环境变量设置:');
      console.error('   GMI_API_KEYS="key1,key2,key3,..."');
      console.error('   或: GMI_API_KEY_1="key1" GMI_API_KEY_2="key2" ...');
      return;
    }

    this.apiKeys.forEach(key => {
      this.keyUsageCount.set(key, 0);
      this.keyLastUsed.set(key, 0);
    });
  }

  private isValidAPIKey(key: string): boolean {
    const parts = key.split('.');
    const isValid = parts.length === 3 && 
                  parts.every(part => part.length > 0) &&
                  key.length > 100;
    
    if (!isValid) {
      console.log(`❌ 无效的 API Key 格式，长度: ${key.length}, 部分数: ${parts.length}`);
    }
    return isValid;
  }

  hasValidKeys(): boolean {
    return this.apiKeys.length > 0;
  }

  getLoadError(): string | null {
    return this.loadError;
  }

  getNextAPIKey(): string {
    if (!this.hasValidKeys()) {
      throw new Error('No valid API keys available');
    }

    const now = Date.now();
    
    this.keyUsageCount.forEach((count, key) => {
      const lastUsed = this.keyLastUsed.get(key) || 0;
      if (now - lastUsed > 60 * 60 * 1000) {
        this.keyUsageCount.set(key, 0);
      }
    });

    let bestKey = this.apiKeys[0];
    let minUsage = this.keyUsageCount.get(bestKey) || 0;
    
    for (const key of this.apiKeys) {
      const usage = this.keyUsageCount.get(key) || 0;
      if (usage < minUsage) {
        minUsage = usage;
        bestKey = key;
      }
    }

    this.keyUsageCount.set(bestKey, minUsage + 1);
    this.keyLastUsed.set(bestKey, now);
    this.currentIndex = this.apiKeys.indexOf(bestKey);

    console.log(`🔑 Using API Key ${this.currentIndex + 1}: ${bestKey.substring(0, 15)}...${bestKey.substring(bestKey.length - 6)} (usage: ${minUsage + 1})`);

    return bestKey;
  }

  getPublicKeyStatus(): { total: number; usage: number[]; error?: string; hasKeys: boolean } {
    const usage: number[] = [];
    this.apiKeys.forEach(key => {
      usage.push(this.keyUsageCount.get(key) || 0);
    });
    
    const result = {
      total: this.apiKeys.length,
      usage,
      hasKeys: this.apiKeys.length > 0
    };

    if (this.loadError && this.apiKeys.length === 0) {
      return { ...result, error: 'API keys configuration error - check server logs' };
    }

    return result;
  }

  private logKeyStatus(): void {
    if (this.loadError) {
      console.log(`❌ API Keys 加载失败: ${this.loadError}`);
      return;
    }
    
    console.log(`🔑 总计 API Keys: ${this.apiKeys.length}`);
    this.apiKeys.forEach((key, index) => {
      console.log(`   Key ${index + 1}: ${key.substring(0, 15)}...${key.substring(key.length - 6)} (长度: ${key.length})`);
    });
  }
}

// ✅ 代理访问认证管理器
class ProxyAuthManager {
  private customToken: string | null = null;

  constructor() {
    this.loadCustomToken();
  }

  private loadCustomToken(): void {
    const token = Deno.env.get('PROXY_API_TOKEN');
    if (token && token.trim().length > 0) {
      this.customToken = token.trim();
      console.log(`✅ 自定义代理 token 已加载: ${token.substring(0, 12)}...${token.substring(token.length - 4)} (长度: ${token.length})`);
    } else {
      console.error('❌ PROXY_API_TOKEN 未设置或为空！');
    }
  }

  validateToken(token: string): boolean {
    if (!this.customToken) {
      console.error('❌ No proxy token configured');
      return false;
    }
    const isValid = this.customToken === token;
    console.log(`🔐 Token validation: ${isValid ? '✅ SUCCESS' : '❌ FAILED'} for token: ${token.substring(0, 8)}...`);
    return isValid;
  }

  hasValidToken(): boolean {
    return this.customToken !== null;
  }
}

// ✅ 初始化管理器 (注意：Netlify 边缘函数的全局状态在冷启动间会丢失)
const keyManager = new APIKeyManager();
const authManager = new ProxyAuthManager();

// ✅ 上游 API 目标地址
const UPSTREAM_BASE = 'https://api.gmi-serving.com';

interface RequestStats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  startTime: number;
  authFailures: number;
  rateLimitHits: number;
}

const stats: RequestStats = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  startTime: Date.now(),
  authFailures: 0,
  rateLimitHits: 0
};

/**
 * 🔄 请求处理器 (Netlify Edge Function 入口)
 */
export default async (request: Request): Promise<Response> => {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const search = url.search;

  stats.totalRequests++;
  console.log(`[REQ ${stats.totalRequests}] ${request.method} ${pathname}${search} from ${request.headers.get('x-nf-client-connection-ip') || 'Unknown'}`);

  // ✅ 根路径显示服务状态（仅 GET 且无 Authorization 头时显示状态页）
  if ((pathname === '/' || pathname === '/index.html') && request.method === 'GET' && !request.headers.get('Authorization')) {
    return htmlResponse(generateStatusPage(request.url));
  }

  // ✅ API 状态页面（无需认证）
  if (pathname === '/status' && request.method === 'GET') {
    return jsonResponse({
      service: "GMI Proxy Server (Netlify Edge)",
      version: "2.0.0",
      uptime: Date.now() - stats.startTime,
      stats,
      keyStatus: keyManager.getPublicKeyStatus(),
      proxyToken: authManager.hasValidToken() ? 'configured' : 'not configured',
      timestamp: new Date().toISOString()
    });
  }

  // ✅ robots.txt
  if (pathname === '/robots.txt' && request.method === 'GET') {
    return textResponse("User-agent: *\nDisallow: /");
  }

  // ✅ 检查代理 token 配置
  if (!authManager.hasValidToken()) {
    console.error('❌ Service unavailable: Proxy token not configured');
    return jsonResponse({
      error: "Service Unavailable",
      message: "Proxy authentication token not configured",
      hint: "Administrator: check server logs for configuration details"
    }, 503);
  }

  // ✅ 检查 API Keys 是否可用
  if (!keyManager.hasValidKeys()) {
    console.error('❌ Service unavailable: No valid API keys');
    return jsonResponse({
      error: "Service Unavailable",
      message: "No valid API keys configured",
      hint: "Administrator: check server logs for configuration details"
    }, 503);
  }

  // ✅ 验证授权（所有 API 请求都需要 token）
  if (!verifyAuth(request)) {
    stats.failedRequests++;
    stats.authFailures++;
    return jsonResponse({
      error: "Unauthorized",
      message: "Valid Bearer token required",
      hint: "Contact administrator for access token"
    }, 401);
  }

  // ✅ 构造目标 URL：直接将路径透传给上游
  const targetUrl = `${UPSTREAM_BASE}${pathname}${search}`;

  // ✅ 获取 API Key
  let apiKey: string;
  try {
    apiKey = keyManager.getNextAPIKey();
  } catch (error) {
    console.error(`🆘 Failed to get API key: ${(error as Error).message}`);
    stats.failedRequests++;
    return jsonResponse({
      error: "Service Unavailable",
      message: "No API keys available",
      details: "Check server logs for more information"
    }, 503);
  }

  // ✅ 预处理请求体 - 解决参数冲突问题
  let requestBody: BodyInit | null = null;

  if (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH') {
    try {
      const clonedRequest = request.clone();
      const bodyText = await clonedRequest.text();
      
      if (bodyText) {
        try {
          const bodyJson = JSON.parse(bodyText);
          
          // ✅ 修复 1: 当 temperature 和 top_p 同时存在时，移除 top_p
          if (bodyJson.temperature !== undefined && bodyJson.top_p !== undefined) {
            console.log(`⚠️ 检测到参数冲突: temperature(${bodyJson.temperature}) 和 top_p(${bodyJson.top_p}) 同时存在，移除 top_p`);
            delete bodyJson.top_p;
          }
          
          // ✅ 修复 2: 针对特定模型的参数清理
          const model = (bodyJson.model || '').toLowerCase();
          if (model.includes('claude')) {
            const unsupportedParams = ['frequency_penalty', 'presence_penalty', 'logprobs', 'top_logprobs'];
            for (const param of unsupportedParams) {
              if (bodyJson[param] !== undefined) {
                console.log(`⚠️ 移除 Claude 不支持的参数: ${param}`);
                delete bodyJson[param];
              }
            }
          }
          
          requestBody = JSON.stringify(bodyJson);
          console.log(`📦 请求体已处理 | 模型: ${model || '未指定'} | 大小: ${(requestBody as string).length} 字节`);
          
        } catch (_parseError) {
          console.log(`📦 请求体非 JSON 格式，原样转发`);
          requestBody = bodyText;
        }
      }
    } catch (e) {
      console.error(`⚠️ 读取请求体失败: ${(e as Error).message}`);
      requestBody = null;
    }
  }

  // ✅ 重试机制
  let retries = 3;
  let response: Response | null = null;

  while (retries > 0) {
    try {
      const headers = new Headers(request.headers);
      
      headers.set("Authorization", `Bearer ${apiKey}`);
      headers.set("User-Agent", getRandomUserAgent());
      headers.set("Accept", "application/json");
      headers.set("Content-Type", "application/json");
      
      headers.delete("Host");
      headers.delete("x-nf-client-connection-ip");

      console.log(`👉 Proxying to: ${targetUrl.split('?')[0]} (attempt ${4 - retries})`);
      
      response = await fetch(targetUrl, {
        method: request.method,
        headers: headers,
        body: requestBody,
        redirect: "follow"
      });

      if (response.status === 401 || response.status === 403) {
        console.log(`⚠️ API Key authentication failed (${response.status}), retrying... (${retries} attempts left)`);
        stats.authFailures++;
        retries--;
        await new Promise(resolve => setTimeout(resolve, 1000 * (4 - retries)));
        continue;
      }

      if (response.status === 429) {
        console.log(`⚠️ Rate limited (${response.status}), retrying... (${retries} attempts left)`);
        stats.rateLimitHits++;
        retries--;
        await new Promise(resolve => setTimeout(resolve, 2000 * (4 - retries)));
        continue;
      }

      console.log(`✅ Response: ${response.status} ${response.statusText}`);
      break;

    } catch (error) {
      console.error(`🆘 Proxy Error: ${(error as Error).message}`);
      retries--;
      await new Promise(resolve => setTimeout(resolve, 1500 * (4 - retries)));
    }
  }

  if (!response) {
    console.error(`🆘 All retries failed for: ${targetUrl.split('?')[0]}`);
    stats.failedRequests++;
    return jsonResponse({
      error: "Bad Gateway",
      message: "All retries failed",
      hint: "Check server logs for detailed error information"
    }, 502);
  }

  stats.successfulRequests++;

  const responseHeaders = new Headers(response.headers);
  responseHeaders.set("X-Proxy-Server", "Netlify Edge Proxy");
  responseHeaders.set("X-API-Key-Rotation", "Enabled");
  responseHeaders.set("X-Retries", String(3 - retries));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders
  });
};

/**
 * 🌐 生成随机 User-Agent
 */
function getRandomUserAgent(): string {
  const uaList: string[] = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
  ];

  return uaList[Math.floor(Math.random() * uaList.length)];
}

/**
 * 🔐 验证请求授权
 */
function verifyAuth(request: Request): boolean {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return false;

  const token = authHeader.replace('Bearer ', '').trim();
  return authManager.validateToken(token);
}

/**
 * 📄 生成公开状态页面
 */
function generateStatusPage(requestUrl: string): string {
  const uptime = Math.floor((Date.now() - stats.startTime) / 1000);
  const keyStatus = keyManager.getPublicKeyStatus();
  const hasProxyToken = authManager.hasValidToken();
  const baseUrl = new URL(requestUrl).origin;

  const successRate = stats.totalRequests > 0 ? 
    ((stats.successfulRequests / stats.totalRequests) * 100).toFixed(1) : '0';

  return `
<!DOCTYPE html>
<html>
<head>
    <title>GMI Proxy Server (Netlify Edge)</title>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
        body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; 
            margin: 0; padding: 20px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
        }
        .container { 
            max-width: 800px; margin: 0 auto; background: white; padding: 30px; 
            border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,0.1);
        }
        .header { text-align: center; margin-bottom: 30px; }
        .status { color: #28a745; font-weight: bold; font-size: 18px; }
        .error { color: #dc3545; font-weight: bold; font-size: 18px; }
        .card { 
            background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 15px 0; 
            border-left: 4px solid #007bff;
        }
        .error-card { border-left: 4px solid #dc3545; background: #f8d7da; }
        .success-card { border-left: 4px solid #28a745; background: #d4edda; }
        .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; }
        .stat-item { text-align: center; padding: 15px; background: white; border-radius: 6px; }
        .stat-number { font-size: 24px; font-weight: bold; color: #007bff; }
        .stat-label { font-size: 14px; color: #666; margin-top: 5px; }
        .endpoint { 
            background: #e9ecef; padding: 15px; border-radius: 6px; 
            font-family: 'Monaco', 'Menlo', monospace; font-size: 14px; margin: 10px 0;
        }
        h1 { color: #333; margin: 0; }
        h2 { color: #555; border-bottom: 2px solid #eee; padding-bottom: 10px; }
        .version { color: #666; font-size: 14px; }
        .key-indicator { 
            display: inline-block; width: 12px; height: 12px; 
            border-radius: 50%; margin: 0 5px; background: #28a745;
        }
        .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🚀 GMI Proxy Server</h1>
            <p class="version">v2.0.0 (Netlify Edge Proxy)</p>
            ${keyStatus.hasKeys && hasProxyToken ? 
              '<p class="status">✅ Service Running Normally</p>' : 
              '<p class="error">❌ Service Configuration Error</p>'
            }
        </div>
      
        ${!hasProxyToken ? `
        <div class="card error-card">
          <h3>❌ Authentication Error</h3>
          <p>Proxy access token not configured.</p>
          <p>Administrator: Please check server logs for configuration details.</p>
        </div>` : ''}
      
        ${!keyStatus.hasKeys ? `
        <div class="card error-card">
          <h3>❌ API Keys Error</h3>
          <p>No valid API keys configured.</p>
          <p>Administrator: Please check server logs for configuration details.</p>
        </div>` : ''}
      
        <div class="card">
            <h2>📊 Service Statistics (Current Instance)</h2>
            <div class="stats-grid">
                <div class="stat-item">
                    <div class="stat-number">${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m</div>
                    <div class="stat-label">Uptime</div>
                </div>
                <div class="stat-item">
                    <div class="stat-number">${stats.totalRequests}</div>
                    <div class="stat-label">Total Requests</div>
                </div>
                <div class="stat-item">
                    <div class="stat-number">${stats.successfulRequests}</div>
                    <div class="stat-label">Successful</div>
                </div>
                <div class="stat-item">
                    <div class="stat-number">${successRate}%</div>
                    <div class="stat-label">Success Rate</div>
                </div>
                <div class="stat-item">
                    <div class="stat-number">${stats.authFailures}</div>
                    <div class="stat-label">Auth Failures</div>
                </div>
                <div class="stat-item">
                    <div class="stat-number">${stats.rateLimitHits}</div>
                    <div class="stat-label">Rate Limits</div>
                </div>
            </div>
        </div>
      
        <div class="card ${hasProxyToken ? 'success-card' : 'error-card'}">
            <h2>🔐 Proxy Authentication</h2>
            <p>${hasProxyToken ? 
              '✅ Configured and ready' :
              '❌ Not configured - service unavailable'
            }</p>
        </div>
      
        <div class="card ${keyStatus.hasKeys ? 'success-card' : 'error-card'}">
            <h2>🔑 API Keys Status</h2>
            <p><strong>Total Keys:</strong> ${keyStatus.total}</p>
            ${keyStatus.hasKeys ? `
                <p><strong>Key Usage Distribution:</strong></p>
                <div style="margin: 10px 0;">
                    ${keyStatus.usage.map((usage, index) => 
                        `<span class="key-indicator"></span>Key ${index + 1}: ${usage} requests`
                    ).join('<br>')}
                </div>
                <p>✅ Load balancing active</p>
            ` : `
                <p>❌ No valid API keys configured</p>
                <p>Service is currently unavailable</p>
            `}
        </div>
      
        ${keyStatus.hasKeys && hasProxyToken ? `
        <div class="card">
            <h2>📡 API Usage</h2>
            <div class="endpoint">
                <strong>Base URL:</strong><br>
                ${baseUrl}<br><br>
                <strong>Example:</strong><br>
                POST ${baseUrl}/v1/chat/completions<br><br>
                <strong>Headers:</strong><br>
                Authorization: Bearer YOUR_PROXY_TOKEN<br>
                Content-Type: application/json
            </div>
            <p><strong>Note:</strong> All paths are proxied directly to upstream API.</p>
        </div>
        ` : ''}
        
        <div class="card">
            <h2>🔗 Available Endpoints</h2>
            <div class="endpoint">
                GET  ${baseUrl}/ - Service status page (browser visit without auth)<br>
                GET  ${baseUrl}/status - JSON status API<br>
                POST ${baseUrl}/* - API proxy (requires Bearer token)
            </div>
        </div>
        
        <div class="footer">
            <p>Last updated: ${new Date().toISOString()}</p>
            <p>Powered by Netlify Edge Functions ⚡</p>
        </div>
    </div>
</body>
</html>
  `;
}

/**
 * 📄 HTML 响应
 */
function htmlResponse(content: string): Response {
  return new Response(content, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Pragma": "no-cache",
      "Expires": "0"
    },
    status: 200
  });
}

/**
 * 📝 文本响应
 */
function textResponse(content: string, status = 200): Response {
  return new Response(content, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
    status
  });
}

/**
 * 📊 JSON 响应
 */
function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
    status
  });
}