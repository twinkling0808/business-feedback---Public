import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useDropzone } from 'react-dropzone';
import { Bot, ChevronDown, FileText, FileUp, Loader2, LogOut, Paperclip, RefreshCw, RotateCcw, Send, X } from 'lucide-react';
import type { FeedbackResult, HistoryItem, PublicAssignment, StudentInfo } from '../types';
import { ApiError, callGas, errorMessage } from '../lib/api';
import { sendWithRecovery } from '../lib/recover';
import { ACCEPT, MAX_FILES, MAX_TEXT_CHARS, MAX_TOTAL_IMAGES, combineSubmission, prepareFile, unsupportedMessage, type AttachedFile } from '../lib/files';
import { totalScore } from '../lib/rubric';
import { Notice, btnAccentSm, btnGhostSm, btnIcon, btnIconDangerSm, btnIconSm, btnPrimary, inputCls } from './ui';
import ResultCard from './ResultCard';

interface Props {
  student: StudentInfo;
  siteTitle: string;
  assignments: PublicAssignment[];
  usage: Record<string, number>;
  maxAttempts: number;
  onAttempt: (assignmentId: string, attempt: number) => void;
  history: HistoryItem[];
  onHistoryChange: (h: HistoryItem[]) => void;
  onRefreshAssignments: () => Promise<void>;
  onLogout: () => void;
}

interface FeedbackResponse {
  attempt: number;
  result: FeedbackResult;
}

export default function FeedbackBoard({ student, siteTitle, assignments, usage, maxAttempts, onAttempt, history, onHistoryChange, onRefreshAssignments, onLogout }: Props) {
  const [assignmentId, setAssignmentId] = useState('');
  const [inputText, setInputText] = useState('');
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [fileError, setFileError] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showRubric, setShowRubric] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [recovering, setRecovering] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef(history);
  historyRef.current = history;
  const filesRef = useRef(files);
  filesRef.current = files;
  const attachChain = useRef<Promise<void>>(Promise.resolve());

  const selected = assignments.find((a) => a.id === assignmentId);
  const usedOf = (id: string) => usage[id] ?? 0;
  const remainingOf = (id: string) => (maxAttempts > 0 ? Math.max(0, maxAttempts - usedOf(id)) : Infinity);
  const exhausted = !!selected && remainingOf(selected.id) === 0;

  useEffect(() => {
    if (assignmentId && !selected) setAssignmentId('');
  }, [assignmentId, selected]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || (history.length === 0 && !isLoading)) return;
    if (window.matchMedia('(min-width: 1024px)').matches) {
      el.scrollTo({ top: el.scrollHeight }); // 넓은 화면: 결과 칸 안에서 맨 아래로
    } else {
      // 좁은 화면(폰·세로 태블릿): 화면 전체가 스크롤되므로, 새로 생긴 결과가 보이게 내려갑니다.
      (el.lastElementChild as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: isLoading ? 'end' : 'start' });
    }
  }, [history, isLoading]);

  /** 파일을 하나씩 읽어 첨부 목록에 더합니다. 개수·이미지 수 상한을 넘거나 읽지 못한 파일은 이유를 알리고 건너뜁니다. */
  const attachMany = useCallback(async (list: File[]) => {
    setFileError('');
    setFileLoading(true);
    const problems: string[] = [];
    try {
      let current = filesRef.current;
      for (const f of list) {
        if (current.length >= MAX_FILES) {
          problems.push(`파일은 ${MAX_FILES}개까지 첨부할 수 있어서 "${f.name}"부터는 추가하지 못했습니다.`);
          break;
        }
        try {
          const prepared = await prepareFile(f);
          const imageCount = current.reduce((n, x) => n + x.prepared.images.length, 0) + prepared.images.length;
          if (imageCount > MAX_TOTAL_IMAGES) {
            problems.push(`"${f.name}": 이미지가 합쳐서 ${MAX_TOTAL_IMAGES}장을 넘어 추가하지 못했습니다. 다른 첨부를 빼거나 쪽수가 적은 파일로 올려주세요.`);
            continue;
          }
          current = [...current, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: f.name, prepared }];
          setFiles(current);
        } catch (e) {
          problems.push(`"${f.name}": ${errorMessage(e)}`);
        }
      }
    } finally {
      setFileError(problems.join('\n'));
      setFileLoading(false);
    }
  }, []);

  // 연달아 올려도 순서대로 하나씩 처리합니다(동시에 읽으면 개수 확인이 어긋남).
  const attach = useCallback(
    (list: File[]) => {
      attachChain.current = attachChain.current.then(() => attachMany(list));
    },
    [attachMany],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted) => accepted.length > 0 && attach(accepted),
    onDropRejected: (rejected) =>
      setFileError(
        rejected.some((r) => /\.hei[cf]$/i.test(r.file.name))
          ? '아이폰 사진 형식(HEIC)은 올릴 수 없습니다. 사진을 JPG로 저장하거나(설정 → 카메라 → 포맷 → 호환성 우선), 화면을 캡처한 이미지를 올려주세요.'
          : unsupportedMessage(rejected[0]?.file.name ?? ''),
      ),
    noClick: true,
    multiple: true,
    accept: ACCEPT,
    useFsAccessApi: false, // 브라우저 기본 파일 선택창 사용 (아이폰·안드로이드·PC에서 동일하게 동작)
  });

  const handlePaste = (e: React.ClipboardEvent) => {
    const pasted: File[] = [];
    for (const item of Array.from(e.clipboardData.items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) pasted.push(new File([blob], `붙여넣은 이미지${pasted.length ? ` ${pasted.length + 1}` : ''}.png`, { type: blob.type }));
      }
    }
    if (pasted.length > 0) attach(pasted);
  };

  const combined = combineSubmission(inputText, files);

  const push = (items: HistoryItem[]) => onHistoryChange([...historyRef.current, ...items]);

  const submit = async () => {
    if (isLoading || fileLoading || !selected || exhausted) return;
    const { text, images, hasContent } = combined;

    if (!hasContent || (text.length < 10 && images.length === 0)) {
      push([{ id: `${Date.now()}`, type: 'error', timestamp: new Date().toISOString(), text: '문서 내용을 확인할 수 없습니다. 텍스트를 직접 붙여넣거나 PDF·이미지 파일을 첨부해주세요.' }]);
      return;
    }

    const typed = inputText.trim();
    const extracted = files.map((f) => f.prepared.text.trim()).find(Boolean) ?? '';
    const preview = [typed || extracted, ...files.map((f) => `[첨부 파일: ${f.name}]`)].filter(Boolean).join('\n\n');
    const userItem: HistoryItem = {
      id: `${Date.now()}`,
      type: 'user',
      timestamp: new Date().toISOString(),
      text: `[${selected.name}]\n${preview.length > 600 ? preview.slice(0, 600) + ' …' : preview}`,
    };
    push([userItem]);
    setIsLoading(true);
    setStatusMsg('');
    // 요청마다 고유 번호를 붙여, 응답이 끊겨도 서버에 저장된 결과를 되찾을 수 있게 합니다.
    const requestId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const base = { accessCode: student.accessCode, studentId: student.studentId, studentName: student.studentName, assignmentId: selected.id };
    try {
      const res = await sendWithRecovery<FeedbackResponse>({
        send: () => callGas<FeedbackResponse>({ action: 'feedback', ...base, apiKey: student.apiKey, text, images, requestId }),
        recover: () => fetchSaved(base, requestId),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        onStatus: setStatusMsg,
      });
      push([{ id: `${Date.now()}-ai`, type: 'ai', timestamp: new Date().toISOString(), text: '', result: res.result, attempt: res.attempt }]);
      onAttempt(selected.id, res.attempt);
      setFiles([]);
    } catch (e) {
      const lost = e instanceof ApiError && ['NETWORK', 'BAD_RESPONSE', 'IN_PROGRESS'].includes(e.code);
      push([{
        id: `${Date.now()}-err`,
        type: 'error',
        timestamp: new Date().toISOString(),
        text: lost
          ? `${errorMessage(e)}\n\n채점은 끝났는데 결과만 못 받았을 수 있습니다. 같은 문서를 다시 요청하기 전에, 잠시 뒤 아래 [저장된 결과 불러오기]를 먼저 눌러 확인해 보세요.`
          : errorMessage(e),
        recoverFor: lost ? { assignmentId: selected.id, requestId } : undefined,
      }]);
    } finally {
      setIsLoading(false);
      setStatusMsg('');
    }
  };

  const fetchSaved = async (base: Record<string, string>, requestId: string): Promise<FeedbackResponse | null> => {
    const r = await callGas<{ found: boolean; attempt: number; result: FeedbackResult }>({ action: 'lastResult', ...base, requestId }, { retries: 0 });
    return r.found ? { attempt: r.attempt, result: r.result } : null;
  };

  /** 연결이 끊겼을 때 서버에 이미 저장된 결과를 다시 불러옵니다. */
  const recoverSaved = async (item: HistoryItem) => {
    if (!item.recoverFor || recovering) return;
    setRecovering(item.id);
    try {
      const base = { accessCode: student.accessCode, studentId: student.studentId, studentName: student.studentName, assignmentId: item.recoverFor.assignmentId };
      const found = await fetchSaved(base, item.recoverFor.requestId);
      if (found) {
        onHistoryChange([
          ...historyRef.current.filter((h) => h.id !== item.id),
          { id: `${Date.now()}-ai`, type: 'ai', timestamp: new Date().toISOString(), text: '', result: found.result, attempt: found.attempt },
        ]);
        onAttempt(item.recoverFor.assignmentId, found.attempt);
      } else {
        push([{ id: `${Date.now()}-nf`, type: 'error', timestamp: new Date().toISOString(), text: '저장된 결과를 찾지 못했습니다. 채점이 끝나지 않았거나(요청이 도착하지 않음) 저장 후 30분이 지났을 수 있습니다. 남은 횟수를 확인하고 다시 요청해주세요.' }]);
        onRefreshAssignments().catch(() => {});
      }
    } catch (e) {
      push([{ id: `${Date.now()}-nf`, type: 'error', timestamp: new Date().toISOString(), text: errorMessage(e) }]);
    } finally {
      setRecovering('');
    }
  };

  const canSubmit = !!selected && !exhausted && (inputText.trim().length > 0 || files.length > 0) && !isLoading && !fileLoading;

  return (
    <div className="max-w-6xl mx-auto min-h-dvh lg:h-dvh flex flex-col bg-white" {...getRootProps()}>
      <input {...getInputProps()} />

      <AnimatePresence>
        {isDragActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#1a3a6b]/90 flex flex-col items-center justify-center text-white p-6"
          >
            <FileUp className="w-20 h-20 mb-4 animate-bounce" />
            <h2 className="text-3xl font-bold mb-2">여기에 파일을 놓으세요</h2>
            <p className="text-lg opacity-80">PDF, 이미지(PNG·JPG·WEBP), 텍스트(TXT)를 인식합니다.</p>
          </motion.div>
        )}
      </AnimatePresence>

      <header className="px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-white z-10 shadow-sm shrink-0 sticky top-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 bg-[#1a3a6b] rounded-lg flex items-center justify-center shrink-0">
            <FileText className="text-white w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-[#1a3a6b] truncate">{siteTitle}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs sm:text-sm font-medium text-[#1a3a6b] bg-blue-50 border border-blue-100 px-3 py-1.5 rounded-full">
            {student.studentId} {student.studentName}
          </span>
          <button onClick={onLogout} className={btnIcon} title="로그아웃">
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      <main className="flex-1 lg:overflow-hidden flex flex-col lg:flex-row">
        {/* 입력 영역 */}
        <section className="w-full lg:w-[460px] p-4 sm:p-6 flex flex-col shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 lg:overflow-y-auto order-1">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-gray-500 tracking-wider">1. 피드백 받을 과제 선택 {maxAttempts > 0 && <span className="font-medium text-gray-400">(남은 횟수 / 과제당 {maxAttempts}회)</span>}</p>
            <button onClick={onRefreshAssignments} className={btnIconSm} title="과제 목록 새로고침">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          {assignments.length === 0 ? (
            <Notice tone="warn">지금 피드백을 받을 수 있는 과제가 없습니다. 교수자가 과제를 열어 두면 여기에 나타납니다.</Notice>
          ) : (
            <div className="flex flex-wrap gap-2">
              {assignments.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setAssignmentId(a.id)}
                  className={`px-3 py-2 rounded-lg text-sm font-bold border transition ${
                    a.id === assignmentId ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-slate-800 border-slate-400 shadow-sm hover:bg-blue-50 hover:border-[#1a3a6b]'
                  }`}
                >
                  {a.name}
                  {maxAttempts > 0 && (
                    <span className={`ml-1.5 text-[11px] font-medium ${a.id === assignmentId ? 'text-blue-100' : remainingOf(a.id) === 0 ? 'text-red-600' : 'text-slate-500'}`}>
                      {remainingOf(a.id)}/{maxAttempts}회
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {selected?.studentNotice && (
            <div className="mt-3"><Notice tone="info">{selected.studentNotice}</Notice></div>
          )}

          {selected && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-gray-50/60">
              <button onClick={() => setShowRubric((v) => !v)} className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-bold text-gray-600">
                <span>평가 기준 보기 · 총 {totalScore(selected.criteria)}점</span>
                <ChevronDown className={`w-4 h-4 transition ${showRubric ? 'rotate-180' : ''}`} />
              </button>
              {showRubric && (
                <div className="px-4 pb-4 space-y-3">
                  {selected.description && <p className="text-xs text-gray-500 whitespace-pre-wrap">{selected.description}</p>}
                  {selected.criteria.map((c) => (
                    <div key={c.id} className="text-xs">
                      <div className="flex justify-between font-bold text-gray-700">
                        <span>{c.name}</span>
                        <span>{c.maxScore}점</span>
                      </div>
                      {c.description && <p className="text-gray-500 mt-0.5 whitespace-pre-wrap">{c.description}</p>}
                      {c.levels.filter((l) => l.description).map((l, i) => (
                        <p key={i} className="text-gray-400 mt-0.5 whitespace-pre-wrap"><b className="text-gray-500">{l.label}</b> {l.description}</p>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between mt-5 mb-2">
            <p className="text-xs font-bold text-gray-500 tracking-wider">2. 문서 입력</p>
            <button type="button" onClick={open} className={btnAccentSm}>
              <Paperclip className="w-3 h-3" /> 파일 첨부 (여러 개 가능)
            </button>
          </div>
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onPaste={handlePaste}
            placeholder={`작성한 문서를 붙여넣거나 직접 입력하세요. PDF·이미지·텍스트 파일은 첨부하거나 드래그해서 올릴 수 있고, 최대 ${MAX_FILES}개까지 함께 올릴 수 있습니다.`}
            className={`${inputCls} min-h-[180px] flex-1 resize-none leading-relaxed`}
          />

          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
            <b>한글(HWP)·워드·PPT 파일은 첨부해도 읽을 수 없습니다.</b> 내용을 복사해서 위 입력칸에 붙여넣거나, <b>PDF 또는 텍스트(TXT) 파일로 저장한 뒤</b> 첨부해주세요.
          </p>

          {fileLoading && (
            <div className="mt-3 flex items-center gap-2 text-xs text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> 파일을 읽는 중...</div>
          )}
          {fileError && <div className="mt-3"><Notice tone="error">{fileError}</Notice></div>}
          {files.length > 0 && (
            <div className="mt-3 space-y-2">
              {files.map((f) => (
                <div key={f.id} className="p-3 bg-blue-50/60 border border-blue-100 rounded-xl flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-gray-700 truncate">{f.name}</p>
                    <p className="text-[11px] text-gray-400">{f.prepared.note}</p>
                  </div>
                  <button onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))} className={btnIconDangerSm} title="첨부 제거">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {files.length > 1 && <p className="text-[11px] text-gray-400">첨부 {files.length}/{MAX_FILES}개 · 모두 한 번에 AI에게 보냅니다. (횟수는 1회만 사용)</p>}
              {combined.truncated && <Notice tone="warn">글자 수가 많아 합친 내용 중 뒤쪽 일부(전체 {MAX_TEXT_CHARS.toLocaleString()}자 초과분)는 잘려서 보내집니다.</Notice>}
            </div>
          )}

          {exhausted && <div className="mt-4"><Notice tone="warn">이 과제는 피드백을 {maxAttempts}회 모두 사용했습니다. 다른 과제를 선택해주세요.</Notice></div>}

          <button onClick={submit} disabled={!canSubmit} className={`${btnPrimary} mt-5 h-14 text-base shadow-md`}>
            {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            {isLoading ? '분석 중...' : 'AI 피드백 요청'}
          </button>
          {!selected && assignments.length > 0 && <p className="text-xs text-gray-400 mt-2 text-center">먼저 피드백 받을 과제를 선택해주세요.</p>}
        </section>

        {/* 결과 영역 */}
        <section ref={scrollRef} className="flex-1 lg:overflow-y-auto p-4 sm:p-6 space-y-5 bg-gray-50/30 order-2 min-h-[40vh] lg:min-h-0">
          {history.length === 0 && !isLoading && (
            <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-gray-500 gap-3">
              <Bot className="w-12 h-12 opacity-20" />
              <p className="font-medium text-center">과제를 고르고 1차 제출했던 내용을 올리면<br />여기에 피드백이 나타납니다.</p>
            </div>
          )}
          <AnimatePresence initial={false}>
            {history.map((item) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex scroll-mt-20 ${item.type === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl p-4 shadow-sm ${
                    item.type === 'user'
                      ? 'bg-[#1a3a6b] text-white rounded-tr-none'
                      : item.type === 'error'
                        ? 'bg-red-50 text-red-700 border border-red-200 rounded-tl-none'
                        : 'bg-white text-gray-800 border border-slate-200 rounded-tl-none w-full'
                  }`}
                >
                  {item.result ? (
                    <ResultCard result={item.result} attempt={item.attempt} maxAttempts={maxAttempts} saveable />
                  ) : (
                    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{item.text}</div>
                  )}
                  {item.recoverFor && (
                    <button onClick={() => recoverSaved(item)} disabled={!!recovering} className={`${btnGhostSm} mt-3`}>
                      {recovering === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />} 저장된 결과 불러오기
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {isLoading && (
            <div className="flex justify-start scroll-mt-20" role="status" aria-live="polite">
              <div className="bg-white p-4 rounded-2xl rounded-tl-none border border-slate-200 flex items-center gap-3 shadow-sm">
                <Loader2 className="w-4 h-4 animate-spin text-[#1a3a6b] shrink-0" />
                <span className="text-sm text-slate-600 font-medium">
                  {statusMsg || 'AI가 문서를 분석 중입니다. 30초 정도 걸릴 수 있어요. 다른 앱으로 넘어가지 말고 기다려주세요.'}
                </span>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="px-6 py-2 bg-gray-50 text-center shrink-0 border-t border-slate-200">
        <p className="text-[10px] text-gray-400 font-medium">이 AI 피드백은 교육용 도구입니다. 최종 평가는 교수자의 기준을 따릅니다.</p>
      </footer>
    </div>
  );
}
