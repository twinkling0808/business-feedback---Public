import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Link2 } from 'lucide-react';
import { detectInAppBrowser, externalOpenUrl, isAndroid, isIOS, isLikelyUnsupported } from '../lib/env';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* 아래 방법으로 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * 카카오톡 같은 앱 안에서 열었거나 오래된 브라우저일 때 보여 주는 안내.
 * - 카카오톡: 한 번 자동으로 기본 브라우저(Safari/Chrome)로 넘기고, 안 되면 버튼으로 안내
 * - 그 밖의 앱: 안드로이드는 Chrome 으로 여는 버튼, iOS 는 메뉴 안내 + 주소 복사
 */
export default function BrowserNotice() {
  const ua = navigator.userAgent;
  const app = useMemo(() => detectInAppBrowser(ua), [ua]);
  const href = window.location.href;
  const external = app ? externalOpenUrl(ua, href) : null;
  const unsupported = isLikelyUnsupported(window as unknown as { CSS?: { registerProperty?: unknown } });
  const [copy, setCopy] = useState<'idle' | 'ok' | 'fail'>('idle');

  useEffect(() => {
    if (!app?.kakao || !external) return;
    try {
      if (sessionStorage.getItem('ext_tried')) return; // 무한 반복 방지: 세션당 한 번만
      sessionStorage.setItem('ext_tried', '1');
    } catch {
      return;
    }
    window.location.href = external;
  }, [app, external]);

  if (!app && !unsupported) return null;

  const menuHint = isIOS(ua, navigator.maxTouchPoints)
    ? '화면 아래쪽의 ⋯ 또는 공유 버튼을 눌러 "Safari로 열기"를 선택하세요.'
    : isAndroid(ua)
      ? '화면 오른쪽 위/아래의 ⋯ 메뉴에서 "다른 브라우저로 열기"(또는 Chrome으로 열기)를 선택하세요.'
      : '기본 브라우저(Chrome, Safari 등)에서 이 주소를 열어 주세요.';

  return (
    <div role="alert" className="bg-amber-50 border-b border-amber-300 text-amber-900 px-4 py-3 text-sm leading-relaxed">
      {app && (
        <>
          <p className="font-bold">{app.name} 안에서 열려 있습니다. 기본 브라우저에서 여는 것을 권장합니다.</p>
          <p className="mt-0.5">앱 안의 화면에서는 파일 첨부, PDF 읽기, 결과 저장이 불안정할 수 있습니다. {external ? '' : menuHint}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {external && (
              <a href={external} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 text-white font-bold px-3 py-2">
                <ExternalLink className="w-4 h-4" /> 기본 브라우저로 열기
              </a>
            )}
            <button
              type="button"
              onClick={async () => setCopy((await copyText(href)) ? 'ok' : 'fail')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700 bg-white text-amber-900 font-bold px-3 py-2"
            >
              <Link2 className="w-4 h-4" /> 주소 복사
            </button>
          </div>
          {copy === 'ok' && <p className="mt-2 font-semibold">주소를 복사했습니다. Safari나 Chrome을 열고 주소창에 붙여넣으세요.</p>}
          {copy === 'fail' && (
            <p className="mt-2">
              복사하지 못했습니다. 아래 주소를 길게 눌러 복사하세요.
              <input readOnly value={href} onFocus={(e) => e.currentTarget.select()} className="mt-1 block w-full rounded border border-amber-400 bg-white px-2 py-1 text-xs" aria-label="사이트 주소" />
            </p>
          )}
        </>
      )}
      {unsupported && (
        <p className={app ? 'mt-3 border-t border-amber-300 pt-3' : ''}>
          <b>오래된 브라우저입니다.</b> 일부 화면이 깨지거나 기능이 동작하지 않을 수 있습니다. iPhone·iPad는 iOS/iPadOS 16.4 이상(설정 → 일반 → 소프트웨어 업데이트), 안드로이드는 Chrome을 최신으로 업데이트해 주세요.
        </p>
      )}
    </div>
  );
}
