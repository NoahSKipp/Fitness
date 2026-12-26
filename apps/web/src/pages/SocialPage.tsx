import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Trophy,
  BookmarkPlus,
  Flag,
  Check,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  Pause,
  Search,
  Pencil,
  Send,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X, MapPin } from "lucide-react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDuration, formatWeight } from "@anvil/shared";
import { apiDelete, apiGet, apiPatch, apiPost } from "../lib/api";
import type {
  FriendsResponse,
  PublicProfile,
  SocialComment,
  SocialPost,
  SocialUser,
  Workout,
} from "../lib/types";
import { breakDates, breakLabel, useMyBreak } from "../lib/breaks";
import { timeAgo } from "../lib/time-ago";
import { useAuthStore } from "../stores/auth-store";
import type { RankTier } from "@anvil/shared";
import { RanksCard } from "../components/social/RanksCard";
import { RankBadge } from "../components/ui/RankBadge";
import {
  ConfirmModal,
  Badge,
  Button,
  Card,
  EmptyState,
  Toggle,
  Input,
  Label,
  Modal,
  PageHeader,
  SegmentedTabs,
  SelectNative,
  Textarea,
  cn,
  useToast,
} from "../components/ui/primitives";
import { UserAvatar } from "../components/layout/AppShell";
import { ExerciseThumbnail } from "../components/workout/ExerciseMedia";
import { HeartRateTimelineChart } from "../components/workout/HeartRateTimelineChart";
import { WorkoutDetailModal } from "../components/social/WorkoutDetailModal";
import { EditWorkoutModal } from "../components/workout/EditWorkoutModal";
import { FriendsNutritionSection } from "../components/social/FriendNutrition";
import { CompareModal, ProfileMediaStrip, ProfileStatsPanel } from "../components/social/ProfileStats";
import { PostPhotos } from "../components/social/PostPhotos";
import { AvatarUploader } from "../components/social/AvatarUploader";
import { ChallengesPanel } from "../components/social/ChallengesPanel";
import {
  BlockedUsersList,
  SafetyDialog,
  type ReportTarget,
} from "../components/social/SafetyDialog";

function WorkoutPostCard({
  post,
  currentUserId,
  weightUnit,
  onOpenProfile,
  onRefresh,
  onReport,
  startWithComments = false,
}: {
  post: SocialPost;
  startWithComments?: boolean;
  currentUserId: string;
  weightUnit: "kg" | "lb";
  onOpenProfile: (userId: string) => void;
  onRefresh: () => void;
  onReport?: (target: ReportTarget) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [commentsOpen, setCommentsOpen] = useState(startWithComments);
  const [commentText, setCommentText] = useState("");
  const [liking, setLiking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [togglingVis, setTogglingVis] = useState(false);

  const { data: commentsData, refetch: refetchComments } = useQuery({
    queryKey: ["social-comments", post.id],
    queryFn: () => apiGet<{ comments: SocialComment[] }>(`/api/v1/social/posts/${post.id}/comments`),
    enabled: commentsOpen,
  });

  const handleToggleVisibility = async () => {
    const nextVis = post.visibility === "private" ? "public" : "private";
    setTogglingVis(true);
    try {
      await apiPatch(`/api/v1/social/posts/${post.id}`, { visibility: nextVis });
      toast(nextVis === "private" ? "Only you can see this post now" : "Everyone can see this post now", "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update visibility", "error");
    } finally {
      setTogglingVis(false);
    }
  };

  const handleLike = async () => {
    setLiking(true);
    try {
      await apiPost(`/api/v1/social/posts/${post.id}/like`);
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update like", "error");
    } finally {
      setLiking(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      await apiPost(`/api/v1/social/posts/${post.id}/comments`, {
        content: commentText.trim(),
      });
      setCommentText("");
      await refetchComments();
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to post comment", "error");
    }
  };

  const handleDeleteComment = async (id: string) => {
    try {
      await apiDelete(`/api/v1/social/comments/${id}`);
      await refetchComments();
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to delete comment", "error");
    }
  };

  const handleCopyRoutine = async () => {
    setCopying(true);
    try {
      const res = await apiPost<{ name: string }>(`/api/v1/social/posts/${post.id}/copy-routine`);
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      toast(`Saved "${res.name}" to your routines!`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to copy routine", "error");
    } finally {
      setCopying(false);
    }
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const handleDeletePost = async () => {
    try {
      await apiDelete(`/api/v1/social/posts/${post.id}`);
      toast("Post deleted", "info");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to delete post", "error");
    }
  };

  const displayedComments = commentsOpen
    ? commentsData?.comments ?? post.recent_comments
    : post.recent_comments.slice(-2);

  const descriptionText = post.caption || post.workout?.description || null;
  const [showAllEx, setShowAllEx] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [editing, setEditing] = useState<Workout | null>(null);
  const openEditor = async () => {
    if (!post.workout) return;
    try {
      const r = await apiGet<{ workout: Workout }>(`/api/v1/workouts/${post.workout.id}`);
      setDetailOpen(false);
      setEditing(r.workout);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not open the workout", "error");
    }
  };
  const [page, setPage] = useState(0);
  const isPager = Boolean(post.photo_url && post.workout);
  const hasHr = Boolean(
    post.workout?.avg_heart_rate_bpm || (post.workout?.heart_rate_samples?.length ?? 0) > 0
  );

  return (
    <Card className="p-4 sm:p-5 space-y-3.5">
      {/* Author Header */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenProfile(post.author.id)}
          className="flex items-center gap-3 text-left min-w-0 cursor-pointer group"
        >
          <UserAvatar
            name={post.author.display_name}
            avatarUrl={post.author.avatar_url}
            size="md"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-ink group-hover:text-ink-soft truncate">
                {post.author.display_name}
              </span>
              {post.author.is_private && (
                <Lock className="w-3 h-3 text-warning shrink-0" />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-faint">
              {post.author.username && <span>@{post.author.username}</span>}
              <span>·</span>
              <span>{timeAgo(post.created_at)}</span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {post.author.id === currentUserId ? (
            <button
              type="button"
              disabled={togglingVis}
              onClick={() => void handleToggleVisibility()}
              title={post.visibility === "private" ? "Private: tap to make public" : `${post.visibility === "friends" ? "Followers only" : "Public"}: tap to make private`}
              aria-label={post.visibility === "private" ? "Private post, tap to make public" : `${post.visibility === "friends" ? "Followers only" : "Public"} post, tap to make private`}
              className={cn(
                "inline-flex h-7 w-7 items-center justify-center rounded-full border cursor-pointer transition-colors",
                post.visibility === "private"
                  ? "bg-warning/15 border-warning/30 text-warning hover:bg-warning/25"
                  : "bg-ink/[0.05] border-ink/10 text-ink-muted hover:text-ink hover:bg-ink/10"
              )}
            >
              {post.visibility === "private" ? <Lock className="w-3.5 h-3.5" /> : post.visibility === "friends" ? <Users className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
            </button>
          ) : post.visibility === "private" ? (
            <Lock className="w-3.5 h-3.5 text-warning" aria-label="Private" />
          ) : post.visibility === "public" ? (
            <Globe className="w-3.5 h-3.5 text-ink-faint" aria-label="Public" />
          ) : (
            <Users className="w-3.5 h-3.5 text-ink-faint" aria-label="Friends" />
          )}
          {post.author.id !== currentUserId && onReport && (
            <button
              type="button"
              onClick={() =>
                onReport({
                  type: "post",
                  id: post.id,
                  authorId: post.author.id,
                  authorName: post.author.display_name,
                })
              }
              className="text-ink-faint hover:text-ink p-2 -m-1 cursor-pointer"
              aria-label="Report or block"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}
          {post.author.id === currentUserId && post.workout && (
            <Button size="icon" variant="ghost" aria-label="Edit workout" onClick={() => void openEditor()}>
              <Pencil className="w-3.5 h-3.5 text-ink-muted" />
            </Button>
          )}
          {post.author.id === currentUserId && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Delete post"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="w-3.5 h-3.5 text-danger" />
            </Button>
          )}
        </div>
      </div>

      {/* Title, Routine Badge & Description */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-bold text-ink">{post.title}</h3>
          {post.workout?.routine_name && post.workout.routine_name !== post.title && (
            <Badge tone="blue">{post.workout.routine_name}</Badge>
          )}
        </div>
        {post.workout?.gym && (
          <div className="flex items-center gap-1 text-xs text-ink-faint">
            <MapPin className="w-3 h-3" /> {post.workout.gym}
          </div>
        )}
        {post.break && (
          <div className="flex items-center gap-1.5 text-sm font-medium text-ink-soft">
            <Pause className="w-3.5 h-3.5 shrink-0 text-accent" /> {breakDates(post.break)}
          </div>
        )}
        {descriptionText && (
          <p className="text-sm text-ink-soft whitespace-pre-line leading-relaxed">
            {descriptionText}
          </p>
        )}
      </div>

      {/* Photo + workout (swipeable pages when both exist) */}
      <div
        className={isPager ? "relative" : "contents"}
      >
      <div
        onScroll={isPager ? (e) => setPage(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)) : undefined}
        className={isPager ? "flex overflow-x-auto snap-x snap-mandatory no-scrollbar gap-2 items-start" : "contents"}
      >
      {post.review_year ? <PostPhotos post={post} /> : post.photo_url && (
        <div className={cn("rounded-xl overflow-hidden border border-ink/[0.08] bg-canvas", isPager && "shrink-0 w-full snap-center")}>
          <img
            src={post.photo_url}
            alt={post.title}
            loading="lazy"
            className="w-full max-h-96 object-cover"
          />
        </div>
      )}

      {/* Linked Workout Summary */}
      {post.workout && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setDetailOpen(true)}
          onKeyDown={(e) => e.key === "Enter" && setDetailOpen(true)}
          className={cn(
            "rounded-xl bg-well border border-ink/[0.07] p-3.5 space-y-3 cursor-pointer active:bg-well transition-colors",
            isPager && "shrink-0 w-full snap-center"
          )}
        >
          <div className="flex flex-wrap items-end gap-x-5 gap-y-2.5 pb-1">
            <div>
              <div className="text-xs text-ink-faint">Time</div>
              <div className="text-base font-bold text-ink tabular-nums leading-tight">
                {formatDuration(post.workout.duration_seconds)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-faint">Volume</div>
              <div className="text-base font-bold text-ink tabular-nums leading-tight">
                {Math.round(formatWeight(post.workout.total_volume_kg, weightUnit)).toLocaleString()}{" "}
                <span className="text-xs font-semibold text-ink-muted">{weightUnit}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-faint">Sets</div>
              <div className="text-base font-bold text-ink tabular-nums leading-tight">
                {post.workout.total_sets}
              </div>
            </div>
            {post.workout.pr_count > 0 && (
              <div>
                <div className="text-xs text-ink-faint">Records</div>
                <div className="flex items-center gap-1 text-base font-bold text-warning tabular-nums leading-tight">
                  <Trophy className="w-4 h-4 text-warning" />
                  {post.workout.pr_count}
                </div>
              </div>
            )}
            {post.workout.avg_heart_rate_bpm ? (
              <div>
                <div className="text-xs text-ink-faint">Avg HR</div>
                <div className="flex items-center gap-1 text-base font-bold text-heart tabular-nums leading-tight">
                  <Heart className="w-3.5 h-3.5 fill-heart text-heart" />
                  {post.workout.avg_heart_rate_bpm}
                </div>
              </div>
            ) : null}
          </div>

          {hasHr && (
            <HeartRateTimelineChart
              avgBpm={post.workout.avg_heart_rate_bpm}
              maxBpm={post.workout.max_heart_rate_bpm}
              minBpm={post.workout.min_heart_rate_bpm}
              activeCaloriesKcal={post.workout.active_calories_kcal}
              deviceName={post.workout.wear_device_name}
              startTime={post.workout.start_time}
              durationSeconds={post.workout.duration_seconds}
              samples={post.workout.heart_rate_samples}
              timeline={post.workout.exercise_timeline}
              compact
            />
          )}

          {post.workout.exercises.length > 0 && (
            <div className="divide-y divide-ink/[0.05] border-t border-ink/[0.06] pt-2">
              {(showAllEx ? post.workout.exercises : post.workout.exercises.slice(0, 3)).map((ex, i) => (
                <div
                  key={`${ex.exercise_id}-${i}`}
                  className="flex items-center justify-between gap-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ExerciseThumbnail
                      name={ex.name}
                      imageUrls={ex.image_urls}
                      className="w-8 h-8 rounded-md"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-soft truncate">
                        {ex.sets_count} {ex.sets_count === 1 ? "set" : "sets"} · {ex.name}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              {post.workout.exercises.length > 3 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAllEx((v) => !v);
                  }}
                  className="w-full pt-2 text-xs text-ink-muted hover:text-ink text-center cursor-pointer"
                >
                  {showAllEx
                    ? "Show less"
                    : `See ${post.workout.exercises.length - 3} more exercises`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      </div>
      {isPager && (
        <div className="flex justify-center gap-1.5 pt-2">
          {[0, 1].map((i) => (
            <span
              key={i}
              className={cn("w-1.5 h-1.5 rounded-full transition-colors", page === i ? "bg-ink" : "bg-ink/25")}
            />
          ))}
        </div>
      )}
      </div>

      {post.workout && (
        <WorkoutDetailModal
          open={detailOpen}
          onOpenChange={setDetailOpen}
          title={post.title}
          workout={post.workout}
          unit={weightUnit}
          onEdit={post.author.id === currentUserId ? openEditor : undefined}
        />
      )}
      <ConfirmModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this post?"
        description={`The post, its likes and its comments are removed for good.${post.workout ? " The workout stays in your history." : post.break ? " Your break goes on." : ""}`}
        onConfirm={handleDeletePost}
      />
      <EditWorkoutModal
        workout={editing}
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
      />

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ink/[0.06]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={liking}
            onClick={() => handleLike()}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
              post.liked_by_me
                ? "bg-danger/15 text-danger"
                : "text-ink-muted hover:text-ink hover:bg-ink/[0.06]"
            )}
          >
            <Heart className={cn("w-4 h-4", post.liked_by_me && "fill-danger")} />
            <span className="tabular-nums">{post.like_count}</span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink hover:bg-ink/[0.06] cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span className="tabular-nums">{post.comment_count}</span>
          </button>
        </div>

        {post.workout && (
          <Button
            size="sm"
            variant="secondary"
            disabled={copying}
            onClick={handleCopyRoutine}
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-ink-soft" />
            {copying ? "Saving..." : "Copy as Routine"}
          </Button>
        )}
      </div>

      {/* Inline Comments */}
      {(commentsOpen || displayedComments.length > 0) && (
        <div className="space-y-2 pt-1">
          {displayedComments.map((c) => (
            <div
              key={c.id}
              className="flex items-start justify-between gap-2 rounded-lg bg-well px-3 py-2 text-xs"
            >
              <div className="flex items-start gap-2 min-w-0">
                <UserAvatar
                  name={c.author.display_name}
                  avatarUrl={c.author.avatar_url}
                  size="xs"
                />
                <div className="min-w-0">
                  <span className="font-semibold text-ink mr-1.5">{c.author.display_name}</span>
                  <span className="text-ink-soft">{c.content}</span>
                  <div className="text-xs text-ink-faint mt-0.5">{timeAgo(c.created_at)}</div>
                </div>
              </div>
              {c.author.id !== currentUserId && onReport && (
                <button
                  type="button"
                  onClick={() =>
                    onReport({
                      type: "comment",
                      id: c.id,
                      authorId: c.author.id,
                      authorName: c.author.display_name,
                    })
                  }
                  className="text-ink-faint hover:text-ink p-1 cursor-pointer shrink-0"
                  aria-label="Report comment"
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
              )}
              {c.author.id === currentUserId && (
                <button
                  type="button"
                  onClick={() => void handleDeleteComment(c.id)}
                  className="text-ink-faint hover:text-danger p-1 cursor-pointer shrink-0"
                  aria-label="Delete comment"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}

          {commentsOpen && (
            <form onSubmit={handleAddComment} className="flex gap-2">
              <Input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a comment..."
                className="h-9 text-xs"
              />
              <Button type="submit" size="sm" disabled={!commentText.trim()}>
                <Send className="w-3.5 h-3.5" />
              </Button>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}

/** What a tapped notification leads to. */
export type SocialTarget = { postId: string } | { profileId: string } | { challengeId: string };

export function SocialPage({
  target = null,
  onTargetConsumed,
}: {
  target?: SocialTarget | null;
  onTargetConsumed?: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const weightUnit = user?.weight_unit ?? "kg";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [tab, setTab] = useState<"feed" | "friends" | "challenges" | "profile">("feed");
  const [compareWith, setCompareWith] = useState<SocialUser | null>(null);
  const [feedScope, setFeedScope] = useState<"friends" | "all" | "mine">("friends");
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [openChallengeId, setOpenChallengeId] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    if ("postId" in target) setOpenPostId(target.postId);
    else if ("challengeId" in target) {
      setTab("challenges");
      setOpenChallengeId(target.challengeId);
    } else setSelectedProfileId(target.profileId);
    onTargetConsumed?.();
  }, [target, onTargetConsumed]);

  const { data: openPost, isError: openPostMissing } = useQuery({
    queryKey: ["social-post", openPostId],
    queryFn: () => apiGet<{ post: SocialPost }>(`/api/v1/social/posts/${openPostId}`),
    enabled: Boolean(openPostId),
    retry: false,
  });

  // Friends search
  const [searchQuery, setSearchQuery] = useState("");

  const myBreak = useMyBreak().data?.break;

  // My Profile editor
  const [profName, setProfName] = useState(user?.display_name ?? "");
  const [profUsername, setProfUsername] = useState(user?.username ?? "");
  const [profBio, setProfBio] = useState(user?.bio ?? "");
  const [profAvatar, setProfAvatar] = useState<string | null>(user?.avatar_url ?? null);
  const [profPrivate, setProfPrivate] = useState(Boolean(user?.is_private));

  useEffect(() => {
    setProfName(user?.display_name ?? "");
    setProfUsername(user?.username ?? "");
    setProfBio(user?.bio ?? "");
    setProfAvatar(user?.avatar_url ?? null);
    setProfPrivate(Boolean(user?.is_private));
  }, [user?.display_name, user?.username, user?.bio, user?.avatar_url, user?.is_private]);

  const { data: feedData, isLoading: feedLoading } = useQuery({
    queryKey: ["social-feed", feedScope],
    queryFn: () =>
      apiGet<{ posts: SocialPost[] }>(`/api/v1/social/feed?scope=${feedScope}&limit=25`),
    enabled: tab === "feed",
  });

  const { data: myPostsData } = useQuery({
    queryKey: ["social-feed", "mine"],
    queryFn: () => apiGet<{ posts: SocialPost[] }>("/api/v1/social/feed?scope=mine&limit=20"),
    enabled: tab === "profile",
  });

  const { data: friendsData } = useQuery({
    queryKey: ["social-friends"],
    queryFn: () => apiGet<FriendsResponse>("/api/v1/social/friends"),
    enabled: tab === "friends" || tab === "profile",
  });

  const { data: searchResults } = useQuery({
    queryKey: ["social-search", searchQuery],
    queryFn: () =>
      apiGet<{ users: SocialUser[] }>(
        `/api/v1/social/users/search?q=${encodeURIComponent(searchQuery.trim())}`
      ),
    enabled: tab === "friends" && searchQuery.trim().length > 0,
  });

  const { data: myAnalytics } = useQuery({
    queryKey: ["analytics", "workouts", 56],
    queryFn: () =>
      apiGet<{
        total_workouts: number;
        total_volume_kg: number;
        calendar_activity: Array<{ date: string; workout_count: number; volume_kg: number }>;
      }>("/api/v1/workouts/analytics/summary?days=56"),
    enabled: tab === "profile",
  });

  const { data: viewedProfile } = useQuery({
    queryKey: ["social-profile", selectedProfileId],
    queryFn: () => apiGet<PublicProfile>(`/api/v1/social/profile/${selectedProfileId}`),
    enabled: Boolean(selectedProfileId),
  });

  const refreshSocial = () => {
    queryClient.invalidateQueries({ queryKey: ["social-feed"] });
    queryClient.invalidateQueries({ queryKey: ["social-friends"] });
    queryClient.invalidateQueries({ queryKey: ["social-post"] });
    if (selectedProfileId) {
      queryClient.invalidateQueries({ queryKey: ["social-profile", selectedProfileId] });
    }
  };

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      updatePreferences({
        display_name: profName.trim() || user?.display_name,
        username: profUsername.trim() || undefined,
        bio: profBio.trim() || null,
        avatar_url: profAvatar,
        is_private: profPrivate,
      }),
    onSuccess: () => {
      toast("Profile updated!", "success");
      refreshSocial();
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  // Build 8-week consistency buckets
  const weeklyBuckets = useMemo(() => {
    const activity = myAnalytics?.calendar_activity ?? [];
    if (activity.length === 0) return [];
    const buckets: Array<{ week: string; workouts: number }> = [];
    for (let i = 0; i < 8; i++) {
      const slice = activity.slice(i * 7, (i + 1) * 7);
      if (slice.length === 0) continue;
      buckets.push({
        week: `W${i + 1}`,
        workouts: slice.reduce((acc, d) => acc + d.workout_count, 0),
      });
    }
    return buckets;
  }, [myAnalytics]);

  const sendFriendReq = async (targetUserId: string) => {
    try {
      const res = await apiPost<{ status: string }>("/api/v1/social/friends/request", { user_id: targetUserId });
      toast(res?.status === "pending" ? "Follow request sent" : "Following", "success");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to follow", "error");
    }
  };

  const acceptFriendReq = async (friendshipId: string) => {
    try {
      await apiPost(`/api/v1/social/friends/${friendshipId}/accept`);
      toast("Follow request approved", "success");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to accept request", "error");
    }
  };

  const removeFriendship = async (friendshipId: string) => {
    try {
      await apiDelete(`/api/v1/social/friends/${friendshipId}`);
      toast("Updated", "info");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update friendship", "error");
    }
  };

  const incomingCount = friendsData?.incoming_requests?.length ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader title="Social" />

      <SegmentedTabs
        items={[
          { id: "feed", label: "Feed" },
          { id: "friends", label: incomingCount > 0 ? `Following (${incomingCount})` : "Following" },
          { id: "challenges", label: "Challenges" },
          { id: "profile", label: "My Profile" },
        ]}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setSearchQuery("");
        }}
      />

      {tab === "challenges" && <ChallengesPanel openId={openChallengeId} onOpen={setOpenChallengeId} onOpenProfile={setSelectedProfileId} onReport={setReportTarget} />}

      {/* FEED TAB */}
      {tab === "feed" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <SelectNative
              aria-label="Feed"
              value={feedScope}
              onChange={(e) => setFeedScope(e.target.value as typeof feedScope)}
              className="h-9 w-auto rounded-lg py-0 pl-3 pr-8 text-sm"
            >
              <option value="friends">Following</option>
              <option value="all">Discover all</option>
              <option value="mine">Mine</option>
            </SelectNative>
          </div>

          {feedLoading ? (
            <div className="py-12 text-center text-xs text-ink-faint">Loading workout feed...</div>
          ) : (feedData?.posts ?? []).length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No workout posts yet"
              description="Every completed workout is posted automatically here unless kept private. Add friends to see their sessions!"
            />
          ) : (
            <div className="space-y-4">
              {(feedData?.posts ?? []).map((p) => (
                <WorkoutPostCard
                  key={p.id}
                  post={p}
                  currentUserId={user?.id ?? ""}
                  weightUnit={weightUnit}
                  onOpenProfile={(id) => setSelectedProfileId(id)}
                  onRefresh={refreshSocial}
                  onReport={setReportTarget}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* FRIENDS TAB */}
      {tab === "friends" && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search athletes by name or @username..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {searchQuery.trim() && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold text-ink-muted">
                Search Results
              </div>
              {(searchResults?.users ?? []).length === 0 ? (
                <div className="text-xs text-ink-faint">No athletes match "{searchQuery}".</div>
              ) : (
                (searchResults?.users ?? []).map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProfileId(u.id)}
                      className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      <UserAvatar name={u.display_name} avatarUrl={u.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate">
                          {u.display_name}
                        </div>
                        <div className="text-xs text-ink-faint truncate">
                          {u.username ? `@${u.username}` : u.bio ?? "Athlete"}
                        </div>
                      </div>
                    </button>
                    <Button size="sm" variant="secondary" onClick={() => void sendFriendReq(u.id)}>
                      <UserPlus className="w-3.5 h-3.5" /> Follow
                    </Button>
                  </div>
                ))
              )}
            </Card>
          )}

          {(friendsData?.incoming_requests ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5 border-ink/40">
              <div className="text-xs font-semibold text-ink-soft">
                Follow Requests ({friendsData!.incoming_requests.length})
              </div>
              {friendsData!.incoming_requests.map((req) => (
                <div
                  key={req.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(req.user.id)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <UserAvatar
                      name={req.user.display_name}
                      avatarUrl={req.user.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        {req.user.display_name}
                      </div>
                      <div className="text-xs text-ink-faint">
                        {req.user.username ? `@${req.user.username}` : "Wants to follow you"}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" onClick={() => void acceptFriendReq(req.friendship_id)}>
                      <Check className="w-3.5 h-3.5" /> Approve
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void removeFriendship(req.friendship_id)}
                    >
                      <X className="w-4 h-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}

          <FriendsNutritionSection />

          <Card className="p-4 space-y-2.5">
            <div className="text-xs font-semibold text-ink-muted">
              Following ({friendsData?.following?.length ?? 0})
            </div>
            {(friendsData?.following ?? []).length === 0 ? (
              <div className="text-xs text-ink-faint py-3">
                You are not following anyone yet. Search or pick athletes below.
              </div>
            ) : (
              friendsData!.following.map((f) => (
                <div
                  key={f.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(f.user.id)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <UserAvatar
                      name={f.user.display_name}
                      avatarUrl={f.user.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        {f.user.display_name}
                      </div>
                      <div className="text-xs text-ink-faint truncate">
                        {f.user.username ? `@${f.user.username}` : f.user.bio ?? ""}
                      </div>
                    </div>
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeFriendship(f.friendship_id)}
                  >
                    <UserMinus className="w-3.5 h-3.5 text-ink-muted" /> Unfollow
                  </Button>
                </div>
              ))
            )}
          </Card>

          {(friendsData?.followers ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold text-ink-muted">
                Followers ({friendsData!.followers.length})
              </div>
              {friendsData!.followers.map((f) => (
                <div
                  key={f.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(f.user.id)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <UserAvatar name={f.user.display_name} avatarUrl={f.user.avatar_url} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">{f.user.display_name}</div>
                      <div className="text-xs text-ink-faint truncate">
                        {f.user.username ? `@${f.user.username}` : f.user.bio ?? ""}
                      </div>
                    </div>
                  </button>
                  {f.i_follow_back ? (
                    <span className="text-xs text-ink-faint shrink-0">Following</span>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void sendFriendReq(f.user.id)}>
                      <UserPlus className="w-3.5 h-3.5" /> Follow back
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          )}

          {(friendsData?.outgoing_requests ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold text-ink-muted">
                Pending Sent ({friendsData!.outgoing_requests.length})
              </div>
              {friendsData!.outgoing_requests.map((req) => (
                <div
                  key={req.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well px-3 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={req.user.display_name}
                      avatarUrl={req.user.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        {req.user.display_name}
                      </div>
                      <div className="text-xs text-ink-faint">Follow request pending</div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeFriendship(req.friendship_id)}
                  >
                    Cancel
                  </Button>
                </div>
              ))}
            </Card>
          )}

          {(friendsData?.discover ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold text-ink-muted">
                Discover Athletes on Server
              </div>
              {friendsData!.discover.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(u.id)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <UserAvatar name={u.display_name} avatarUrl={u.avatar_url} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        {u.display_name}
                      </div>
                      <div className="text-xs text-ink-faint truncate">
                        {u.username ? `@${u.username}` : u.bio ?? "Anvil athlete"}
                      </div>
                    </div>
                  </button>
                  <Button size="sm" variant="secondary" onClick={() => void sendFriendReq(u.id)}>
                    <UserPlus className="w-3.5 h-3.5" /> Follow
                  </Button>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {/* MY PROFILE TAB */}
      {tab === "profile" && (
        <div className="space-y-4">
          <RanksCard />
          <Card className="p-5 space-y-4">
            <AvatarUploader
              name={profName}
              value={profAvatar}
              onChange={(url) => setProfAvatar(url)}
              size="lg"
            />
            {myBreak && (
              <div className="flex items-start gap-1.5 text-xs">
                <Pause className="w-3.5 h-3.5 mt-px shrink-0 text-accent" />
                <div className="min-w-0 break-words">
                  <span className="font-semibold text-ink">{breakLabel(myBreak)}</span>
                  {myBreak.reason && <span className="text-ink-muted"> · {myBreak.reason}</span>}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Display Name</Label>
                <Input value={profName} onChange={(e) => setProfName(e.target.value)} />
              </div>
              <div>
                <Label>Username (@handle)</Label>
                <Input
                  value={profUsername}
                  onChange={(e) => setProfUsername(e.target.value)}
                  placeholder="noah_lifts"
                />
              </div>
            </div>
            <div>
              <Label>Bio</Label>
              <Textarea
                rows={2}
                value={profBio}
                onChange={(e) => setProfBio(e.target.value)}
                placeholder="Share your training split, goals, or PR milestones..."
              />
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.06] p-3 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-ink/10 text-ink-soft flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink">Private Profile</div>
                  <div className="text-xs text-ink-faint">
                    Default new workouts to private and hide your profile &amp; posts from non-followers.
                  </div>
                </div>
              </div>
              <Toggle
                checked={profPrivate}
                onChange={setProfPrivate}
                ariaLabel="Private profile"
              />
            </label>

            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={saveProfileMutation.isPending}
                onClick={() => saveProfileMutation.mutate()}
              >
                {saveProfileMutation.isPending ? "Saving..." : "Save Profile"}
              </Button>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-base font-semibold text-ink">Blocked athletes</h3>
            <BlockedUsersList />
          </Card>

          <div className="grid grid-cols-3 gap-3">
            <Card className="flex flex-col justify-between px-2 py-3.5 text-center">
              <div className="text-xs text-ink-faint">Workouts (8w)</div>
              <div className="font-stat text-2xl font-bold text-ink tabular-nums mt-1">
                {myAnalytics?.total_workouts ?? 0}
              </div>
            </Card>
            <Card className="flex flex-col justify-between px-2 py-3.5 text-center">
              <div className="text-xs text-ink-faint">Volume (8w)</div>
              <div className="font-stat text-2xl font-bold text-ink tabular-nums mt-1">
                {Math.round(formatWeight(myAnalytics?.total_volume_kg ?? 0, weightUnit)).toLocaleString()}
              </div>
            </Card>
            <Card className="flex flex-col justify-between px-2 py-3.5 text-center">
              <div className="text-xs text-ink-faint">Followers · Following</div>
              <div className="font-stat text-2xl font-bold text-ink tabular-nums mt-1">
                {friendsData?.followers?.length ?? 0} · {friendsData?.following?.length ?? 0}
              </div>
            </Card>
          </div>

          {weeklyBuckets.length > 0 && (
            <Card className="p-4">
              <div className="text-xs font-semibold text-ink mb-3">
                8-Week Consistency (Workouts / Week)
              </div>
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyBuckets} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                    <XAxis dataKey="week" stroke="var(--color-ink-faint)" fontSize={11} />
                    <YAxis stroke="var(--color-ink-faint)" fontSize={11} allowDecimals={false} width={24} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: "color-mix(in srgb, var(--color-ink) 6%, transparent)" }}
                      contentStyle={{
                        backgroundColor: "var(--color-surface)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="workouts" fill="var(--color-accent)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-ink-muted">
              My Workouts Feed
            </h3>
            {(myPostsData?.posts ?? []).length === 0 ? (
              <div className="text-xs text-ink-faint">
                Complete a workout to see it here automatically.
              </div>
            ) : (
              (myPostsData?.posts ?? []).map((p) => (
                <WorkoutPostCard
                  key={p.id}
                  post={p}
                  currentUserId={user?.id ?? ""}
                  weightUnit={weightUnit}
                  onOpenProfile={(id) => setSelectedProfileId(id)}
                  onRefresh={refreshSocial}
                  onReport={setReportTarget}
                />
              ))
            )}
          </div>
        </div>
      )}

      <SafetyDialog
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onBlocked={() => {
          setSelectedProfileId(null);
          setOpenChallengeId(null);
          refreshSocial();
        }}
      />

      <CompareModal
        other={compareWith}
        weightUnit={weightUnit}
        onClose={() => setCompareWith(null)}
      />

      {/* FRIEND PROFILE MODAL */}
      <Modal open={openPostId !== null} onOpenChange={(o) => !o && setOpenPostId(null)} title="Workout" fullScreenMobile>
        {openPostMissing ? (
          <p className="py-10 text-center text-sm text-ink-muted">This workout post is no longer available.</p>
        ) : openPost ? (
          <WorkoutPostCard
            key={openPost.post.id}
            post={openPost.post}
            currentUserId={user?.id ?? ""}
            weightUnit={weightUnit}
            startWithComments
            onOpenProfile={(id) => {
              setOpenPostId(null);
              setSelectedProfileId(id);
            }}
            onRefresh={refreshSocial}
            onReport={setReportTarget}
          />
        ) : (
          <p className="py-10 text-center text-sm text-ink-muted">Loading...</p>
        )}
      </Modal>

      <Modal
        open={Boolean(selectedProfileId)}
        onOpenChange={(o) => !o && setSelectedProfileId(null)}
        title={viewedProfile?.user.display_name ?? "Athlete Profile"}
        description={viewedProfile?.user.username ? `@${viewedProfile.user.username}` : undefined}
        maxWidth="max-w-xl"
        fullScreenMobile
      >
        {!viewedProfile ? (
          <div className="py-10 text-center text-xs text-ink-faint">Loading profile...</div>
        ) : (
          <div className="space-y-4">
            {!viewedProfile.profile_locked && <ProfileMediaStrip posts={viewedProfile.posts} />}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  name={viewedProfile.user.display_name}
                  avatarUrl={viewedProfile.user.avatar_url}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-lg font-bold text-ink truncate">
                      {viewedProfile.user.display_name}
                    </span>
                    {viewedProfile.user.is_private && (
                      <Lock className="w-4 h-4 text-warning shrink-0" />
                    )}
                  </div>
                  {viewedProfile.user.username && (
                    <div className="text-xs text-ink-soft">@{viewedProfile.user.username}</div>
                  )}
                  {viewedProfile.user.bio && (
                    <p className="text-xs text-ink-muted mt-1">{viewedProfile.user.bio}</p>
                  )}
                  {viewedProfile.break && (
                    <div className="mt-2 flex items-start gap-1.5 text-xs">
                      <Pause className="w-3.5 h-3.5 mt-px shrink-0 text-accent" />
                      <div className="min-w-0 break-words">
                        <span className="font-semibold text-ink">{breakLabel(viewedProfile.break)}</span>
                        {viewedProfile.break.reason && <span className="text-ink-muted"> · {viewedProfile.break.reason}</span>}
                      </div>
                    </div>
                  )}
                  {(viewedProfile.badges ?? []).length > 0 && (
                    <div className="flex gap-1.5 mt-2">
                      {viewedProfile.badges!.map((b) => (
                        <RankBadge
                          key={b.lift}
                          tier={b.tier as RankTier}
                          size={48}
                          label={{ squat: "SQ", bench: "BP", deadlift: "DL", ohp: "OHP", row: "ROW" }[b.lift]}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {viewedProfile.friendship_status === "none" && (
                  <Button size="sm" onClick={() => void sendFriendReq(viewedProfile.user.id)}>
                    <UserPlus className="w-3.5 h-3.5" /> {viewedProfile.follows_you ? "Follow back" : "Follow"}
                  </Button>
                )}
                {viewedProfile.incoming_request_id && (
                  <Button
                    size="sm"
                    className="mb-1.5"
                    onClick={() => void acceptFriendReq(viewedProfile.incoming_request_id!)}
                  >
                    <Check className="w-3.5 h-3.5" /> Approve request
                  </Button>
                )}
                {viewedProfile.friendship_status === "pending_outgoing" && viewedProfile.friendship_id && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void removeFriendship(viewedProfile.friendship_id!)}
                  >
                    Requested
                  </Button>
                )}
                {viewedProfile.friendship_status === "following" && viewedProfile.friendship_id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void removeFriendship(viewedProfile.friendship_id!)}
                  >
                    <UserCheck className="w-3.5 h-3.5 text-success" /> Following
                  </Button>
                )}
                {viewedProfile.friendship_status !== "self" && (
                  <button
                    type="button"
                    onClick={() =>
                      setReportTarget({
                        type: "user",
                        id: viewedProfile.user.id,
                        authorId: viewedProfile.user.id,
                        authorName: viewedProfile.user.display_name,
                      })
                    }
                    className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-ink-faint hover:text-ink cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" /> Report or block
                  </button>
                )}
              </div>
            </div>

            {viewedProfile.profile_locked ? (
              <div className="rounded-2xl bg-well border border-ink/[0.07] p-8 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-warning/15 text-warning flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold text-ink">This Profile is Private</div>
                <div className="text-xs text-ink-muted">
                  Follow them to see their workouts and stats. They need to approve your request.
                </div>
              </div>
            ) : (
              <>
                <ProfileStatsPanel
                  profile={viewedProfile}
                  weightUnit={weightUnit}
                  onCompare={() => setCompareWith(viewedProfile.user)}
                />

                <div className="space-y-3">
                  {viewedProfile.posts.length === 0 ? (
                    <div className="text-xs text-ink-faint text-center py-6">
                      No visible workout posts yet.
                    </div>
                  ) : (
                    viewedProfile.posts.map((p) => (
                      <WorkoutPostCard
                        key={p.id}
                        post={p}
                        currentUserId={user?.id ?? ""}
                        weightUnit={weightUnit}
                        onOpenProfile={() => {}}
                        onRefresh={refreshSocial}
                  onReport={setReportTarget}
                      />
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
