import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Map frontend routes to backend routes with pattern matching
const endpointMappings: Record<string, string> = {
  'auth/login': 'api/v2/login',
  'auth/token': 'api/v1/token',
};

// Explicitly type params
interface RouteParams {
  params: {
    slug: string[];
  };
}

async function handleRequest(request: NextRequest, { params }: RouteParams) {
  try {
    const path = params.slug.join('/');
    let backendPath = endpointMappings[path];

    // If no exact match, check for dynamic image path
    if (!backendPath && path.startsWith('user/image/')) {
      // Extract the filename from the path
      // path = "user/image/filename.jpg" -> backendPath = "api/v1/storage/image/filename.jpg"
      const filename = path.replace('user/image/', '');
      backendPath = `api/v1/storage/image/${filename}`;
    }

    if (!backendPath) {
      return NextResponse.json(
        { message: 'Endpoint not found', path },
        { status: 404 }
      );
    }

    const apiBase = process.env.NEXT_PUBLIC_API_URL;
    if (!apiBase) {
      return NextResponse.json(
        { message: 'Server configuration error' },
        { status: 500 }
      );
    }

    const fullBackendUrl = `${apiBase}/${backendPath}`;

    // Check if this is a file upload endpoint
    const isUploadEndpoint = path === 'user/upload';
    const isImageGetEndpoint = path.startsWith('user/image/');
    const contentType = request.headers.get('content-type') || '';

    const headers: Record<string, string> = {
      accept: '*/*',
      Authorization: request.headers.get('authorization') ?? '',
      SecretKey: request.headers.get('SecretKey') ?? '',
    };

    const requestOptions: RequestInit = {
      method: request.method,
      headers,
    };

    // Handle request body based on content type (only for non-GET requests)
    if (['POST', 'PUT', 'PATCH'].includes(request.method)) {
      if (isUploadEndpoint || contentType.includes('multipart/form-data')) {
        // Handle FormData for file uploads
        const formData = await request.formData();
        requestOptions.body = formData;
        // Don't set Content-Type header for FormData - let browser set it with boundary
        delete headers['Content-Type'];
      } else if (contentType.includes('application/json')) {
        // Handle JSON data
        try {
          const body = await request.json();
          headers['Content-Type'] = 'application/json';
          requestOptions.body = JSON.stringify(body);
        } catch {
          return NextResponse.json(
            { message: 'Invalid JSON body' },
            { status: 400 }
          );
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        // Handle URL-encoded form data
        const formData = await request.formData();
        const urlEncoded = new URLSearchParams();
        formData.forEach((value, key) => {
          if (typeof value === 'string') {
            urlEncoded.append(key, value);
          }
        });
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        requestOptions.body = urlEncoded;
      } else {
        // Handle raw text or other types
        const text = await request.text();
        if (text) {
          requestOptions.body = text;
          if (contentType) {
            headers['Content-Type'] = contentType;
          }
        }
      }
    }

    // Update headers in request options
    requestOptions.headers = headers;

    // Fetch from backend
    const apiResponse = await fetch(fullBackendUrl, requestOptions);

    // Special handling for image responses
    if (isImageGetEndpoint && request.method === 'GET') {
      // For image responses, return the response as-is
      const responseHeaders = new Headers();
      
      // Copy relevant headers from the backend response
      const contentType = apiResponse.headers.get('content-type');
      const contentLength = apiResponse.headers.get('content-length');
      const cacheControl = apiResponse.headers.get('cache-control');
      
      if (contentType) responseHeaders.set('content-type', contentType);
      if (contentLength) responseHeaders.set('content-length', contentLength);
      if (cacheControl) responseHeaders.set('cache-control', cacheControl);
      
      // Forward cookies if present
      const setCookie = apiResponse.headers.get('set-cookie');
      if (setCookie) responseHeaders.set('set-cookie', setCookie);

      return new Response(apiResponse.body, {
        status: apiResponse.status,
        headers: responseHeaders,
      });
    }

    // Handle JSON responses for other endpoints
    const responseContentType = apiResponse.headers.get('content-type');
    const data = responseContentType?.includes('application/json')
      ? await apiResponse.json()
      : await apiResponse.text();

    const res = NextResponse.json(data, { status: apiResponse.status });

    // Forward cookies if present
    const setCookie = apiResponse.headers.get('set-cookie');
    if (setCookie) res.headers.set('set-cookie', setCookie);

    return res;
  } catch (error: any) {
    return NextResponse.json(
      { message: 'Internal server error', error: error?.message },
      { status: 500 }
    );
  }
}

export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const DELETE = handleRequest;
export const PATCH = handleRequest;