import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Play,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../services/api';
import type { CreateRunPayload, RunAuthMode } from '../types/api';

type OptionalPanel = 'instructions' | 'auth' | 'settings' | null;

export function NewRunPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [targetUrl, setTargetUrl] = useState(
    searchParams.get('url') || ''
  );
  const [activePanel, setActivePanel] = useState<OptionalPanel>(null);

  const [instructions, setInstructions] = useState('');
  const [authMode, setAuthMode] = useState<RunAuthMode>('none');
  const [loginUrl, setLoginUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showAdvancedAuth, setShowAdvancedAuth] = useState(false);
  const [usernameTarget, setUsernameTarget] = useState('');
  const [passwordTarget, setPasswordTarget] = useState('');
  const [submitTarget, setSubmitTarget] = useState('');
  const [successIndicator, setSuccessIndicator] = useState('');
  const [storageStateJson, setStorageStateJson] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [explorationDepth, setExplorationDepth] = useState(2);
  const [maxPages, setMaxPages] = useState(6);
  const [maxTestCases, setMaxTestCases] = useState(10);
  const [browser, setBrowser] = useState<'chromium' | 'firefox' | 'webkit'>(
    'chromium'
  );
  const [timeoutMs, setTimeoutMs] = useState(25000);
  const [enableRecovery, setEnableRecovery] = useState(true);
  const [maxRecoveryRetries, setMaxRecoveryRetries] = useState(2);
  const [captureInteractionScreenshots, setCaptureInteractionScreenshots] =
    useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const togglePanel = (panel: Exclude<OptionalPanel, null>) => {
    setActivePanel((prev) => (prev === panel ? null : panel));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const rawUrl = targetUrl.trim();
    const candidateUrl =
      rawUrl && !/^https?:\/\//i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;

    try {
      const parsed = new URL(candidateUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError('Target URL must begin with http:// or https://');
        return;
      }
    } catch {
      setError('Please enter a valid target website URL (e.g., https://your-app.com)');
      return;
    }

    let authPayload: CreateRunPayload['auth'] | undefined;
    if (authMode === 'form_login') {
      if (!username.trim() || !password) {
        setError('Please enter both Username / Email and Password for Form Login.');
        setActivePanel('auth');
        return;
      }
      if (loginUrl.trim()) {
        try {
          const parsedLogin = new URL(loginUrl.trim());
          if (parsedLogin.protocol !== 'http:' && parsedLogin.protocol !== 'https:') {
            setError('Login URL must begin with http:// or https://');
            setActivePanel('auth');
            return;
          }
        } catch {
          setError('Please enter a valid Login URL (e.g., https://example.com/login)');
          setActivePanel('auth');
          return;
        }
      }
      authPayload = {
        mode: 'form_login',
        loginUrl: loginUrl.trim() || undefined,
        username: username.trim(),
        password,
        usernameTarget: usernameTarget.trim() || undefined,
        passwordTarget: passwordTarget.trim() || undefined,
        submitTarget: submitTarget.trim() || undefined,
        successIndicator: successIndicator.trim() || undefined,
      };
    } else if (authMode === 'storage_state') {
      if (!storageStateJson.trim()) {
        setError('Please paste or upload a Playwright storageState JSON payload.');
        setActivePanel('auth');
        return;
      }
      try {
        const parsedState = JSON.parse(storageStateJson.trim()) as {
          cookies?: unknown;
          origins?: unknown;
        };
        if (
          !parsedState ||
          typeof parsedState !== 'object' ||
          (!Array.isArray(parsedState.cookies) && !Array.isArray(parsedState.origins))
        ) {
          setError(
            'Session Storage JSON must contain a "cookies" and/or "origins" array.'
          );
          setActivePanel('auth');
          return;
        }
      } catch {
        setError('Session Storage JSON is not valid JSON.');
        setActivePanel('auth');
        return;
      }
      authPayload = {
        mode: 'storage_state',
        storageStateJson: storageStateJson.trim(),
      };
    }

    const payload: CreateRunPayload = {
      targetUrl: candidateUrl,
      instructions: instructions.trim() || undefined,
      explorationDepth,
      maxPages,
      maxTestCases,
      browser,
      timeoutMs,
      enableRecovery,
      maxRecoveryRetries,
      captureInteractionScreenshots,
      ...(authPayload ? { auth: authPayload } : {}),
    };

    setSubmitting(true);
    try {
      const created = await api.createRun(payload);
      navigate(`/runs/${created.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to launch test run'
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-6rem)] flex-col items-center justify-center py-8">
      <div className="w-full max-w-2xl space-y-6">
        {/* Centered Hero Brand & Subtitle */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <h1 className="text-3xl font-bold tracking-tight text-zinc-100 sm:text-4xl">
            TestForge
          </h1>
          <p className="text-sm text-zinc-400 sm:text-base">
            Autonomous AI testing for any web application
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-300 text-center">
              {error}
            </div>
          )}

          {/* Hero URL Input Bar */}
          <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-2 shadow-2xl shadow-black/40 focus-within:border-indigo-500/70 transition-colors sm:flex-row sm:items-center">
            <div className="flex flex-1 items-center gap-3 pl-3">
              <Globe className="h-5 w-5 flex-shrink-0 text-zinc-500" />
              <input
                type="text"
                required
                aria-label="Target website URL"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://your-app.com"
                className="w-full bg-transparent py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none sm:text-base"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors flex-shrink-0"
            >
              <Play className="h-4 w-4" />
              {submitting ? 'Starting...' : 'Run Tests'}
            </button>
          </div>

          {/* Minimal Optional Pill Toggles */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => togglePanel('instructions')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activePanel === 'instructions' || instructions.trim()
                  ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Add instructions
              {instructions.trim() ? ' (active)' : ''}
            </button>

            <button
              type="button"
              onClick={() => togglePanel('auth')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activePanel === 'auth' || authMode !== 'none'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Target site login
              {authMode !== 'none' ? ` (${authMode.replace(/_/g, ' ')})` : ''}
            </button>

            <button
              type="button"
              onClick={() => togglePanel('settings')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activePanel === 'settings'
                  ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Settings
              <span className="text-[11px] text-zinc-500">
                · {browser} · {maxTestCases} tests
              </span>
            </button>
          </div>

          {/* Expanded Optional Panel: Instructions */}
          {activePanel === 'instructions' && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Testing Instructions / Focus Areas
              </label>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g., Focus on form validation, search filtering, and checkout flow behavior..."
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {/* Expanded Optional Panel: Target Site Authentication */}
          {activePanel === 'auth' && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                  <Lock className="h-3.5 w-3.5 text-indigo-400" />
                  Target Website Authentication
                </div>
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-1 text-xs">
                  {(
                    [
                      { key: 'none', label: 'Public (No Auth)' },
                      { key: 'form_login', label: 'Form Login' },
                      { key: 'storage_state', label: 'Session Storage JSON' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setAuthMode(tab.key)}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        authMode === tab.key
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {authMode === 'none' && (
                <p className="text-xs text-zinc-500">
                  TestForge will explore and test publicly accessible pages without signing in.
                </p>
              )}

              {authMode === 'form_login' && (
                <div className="space-y-3 border-t border-zinc-800 pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Login URL (optional)
                      </label>
                      <input
                        type="url"
                        value={loginUrl}
                        onChange={(e) => setLoginUrl(e.target.value)}
                        placeholder="Defaults to Target URL"
                        className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Username / Email
                      </label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="qa-user@example.com"
                        className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-950 pl-3 pr-8 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-2 text-zinc-400 hover:text-zinc-200"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/60">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedAuth((s) => !s)}
                      className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
                    >
                      <span className="flex items-center gap-1.5">
                        <KeyRound className="h-3.5 w-3.5" />
                        Advanced Field Hints (Optional)
                      </span>
                      {showAdvancedAuth ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {showAdvancedAuth && (
                      <div className="grid grid-cols-1 gap-3 border-t border-zinc-800 p-3 sm:grid-cols-2">
                        <input
                          type="text"
                          value={usernameTarget}
                          onChange={(e) => setUsernameTarget(e.target.value)}
                          placeholder="Username field hint (e.g., Work Email)"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                        />
                        <input
                          type="text"
                          value={passwordTarget}
                          onChange={(e) => setPasswordTarget(e.target.value)}
                          placeholder="Password field hint (e.g., Password)"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                        />
                        <input
                          type="text"
                          value={submitTarget}
                          onChange={(e) => setSubmitTarget(e.target.value)}
                          placeholder="Submit button hint (e.g., Sign in)"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                        />
                        <input
                          type="text"
                          value={successIndicator}
                          onChange={(e) => setSuccessIndicator(e.target.value)}
                          placeholder="Success indicator (e.g., /dashboard)"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {authMode === 'storage_state' && (
                <div className="space-y-3 border-t border-zinc-800 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-zinc-400">
                      Playwright <code>storageState</code> JSON
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          setStorageStateJson(String(reader.result || ''));
                          setUploadedFileName(file.name);
                        };
                        reader.readAsText(file);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-indigo-500"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload .json File
                    </button>
                  </div>
                  {uploadedFileName && (
                    <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Loaded {uploadedFileName}
                    </div>
                  )}
                  <textarea
                    rows={4}
                    value={storageStateJson}
                    onChange={(e) => setStorageStateJson(e.target.value)}
                    placeholder='{"cookies": [{"name": "session", "value": "...", "domain": "example.com", "path": "/"}], "origins": []}'
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Expanded Optional Panel: Execution Settings */}
          {activePanel === 'settings' && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Exploration Depth (0–5)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={explorationDepth}
                    onChange={(e) => setExplorationDepth(Number(e.target.value))}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Max Pages (1–20)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={maxPages}
                    onChange={(e) => setMaxPages(Number(e.target.value))}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Max Tests (1–30)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={maxTestCases}
                    onChange={(e) => setMaxTestCases(Number(e.target.value))}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Browser
                  </label>
                  <select
                    value={browser}
                    onChange={(e) =>
                      setBrowser(
                        e.target.value as 'chromium' | 'firefox' | 'webkit'
                      )
                    }
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                  >
                    <option value="chromium">Chromium</option>
                    <option value="firefox">Firefox</option>
                    <option value="webkit">WebKit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Timeout (ms)
                  </label>
                  <input
                    type="number"
                    min={3000}
                    max={60000}
                    step={1000}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(Number(e.target.value))}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Recovery Retries
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    disabled={!enableRecovery}
                    value={maxRecoveryRetries}
                    onChange={(e) => setMaxRecoveryRetries(Number(e.target.value))}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 border-t border-zinc-800/80">
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableRecovery}
                    onChange={(e) => setEnableRecovery(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 text-indigo-600"
                  />
                  Enable Autonomous Failure Recovery
                </label>
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captureInteractionScreenshots}
                    onChange={(e) =>
                      setCaptureInteractionScreenshots(e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 text-indigo-600"
                  />
                  Capture Interaction Screenshots
                </label>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
