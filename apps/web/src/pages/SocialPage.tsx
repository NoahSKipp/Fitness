import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  BookmarkPlus,
  Check,
  Heart,
  ImagePlus,
  MessageCircle,
  Plus,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDuration, formatWeight } from "@anvil/shared";
import { apiDelete, apiGet, apiPost } from "../lib/api";
import type {
  FriendsResponse,
  PublicProfile,
  SocialComment,
  SocialPost,
  SocialUser,
  Workout,
} from "../lib/types";
import { useAuthStore } from "../stores/auth-store";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
  SelectNative,
  Textarea,
  cn,
  useToast,
} from "../components/ui/primitives";
import { UserAvatar } from "../components/layout/AppShell";
import { ExerciseThumbnail } from "../components/workout/ExerciseMedia";
import { AvatarUploader, resizePhotoDataUrl } from "../components/social/AvatarUploader";

function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString();
}

function WorkoutPostCard({
  post,
  currentUserId,
  weightUnit,
  onOpenProfile,
  onRefresh,
}: {
  post: SocialPost;
  currentUserId: string;
  weightUnit: "kg" | "lb";
  onOpenProfile: (userId: string) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [liking, setLiking] = useState(false);
  const [copying, setCopying] = useState(false);

  const { data: commentsData, refetch: refetchComments } = useQuery({
    queryKey: ["social-comments", post.id],
    queryFn: () => apiGet<{ comments: SocialComment[] }>(`/api/v1/social/posts/${post.id}/comments`),
    enabled: commentsOpen,
  });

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
            <div className="text-sm font-semibold text-white group-hover:text-[#60A5FA] truncate">
              {post.author.display_name}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#6B7280]">
              {post.author.username && <span>@{post.author.username}</span>}
              <span>·</span>
              <span>{timeAgo(post.created_at)}</span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <Badge tone={post.visibility === "public" ? "blue" : post.visibility === "private" ? "neutral" : "cyan"}>
            {post.visibility}
          </Badge>
          {post.author.id === currentUserId && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Delete post"
              onClick={handleDeletePost}
            >
              <Trash2 className="w-3.5 h-3.5 text-[#FB7185]" />
            </Button>
          )}
        </div>
      </div>

      {/* Title & Caption */}
      <div>
        <h3 className="text-base font-bold text-white">{post.title}</h3>
        {post.caption && (
          <p className="text-sm text-[#D1D5DB] mt-1 whitespace-pre-line leading-relaxed">
            {post.caption}
          </p>
        )}
      </div>

      {/* Photo */}
      {post.photo_url && (
        <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-black">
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
        <div className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3.5 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Time</div>
              <div className="font-mono text-sm font-bold text-white tabular-nums">
                {formatDuration(post.workout.duration_seconds)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Volume</div>
              <div className="font-mono text-sm font-bold text-white tabular-nums">
                {Math.round(formatWeight(post.workout.total_volume_kg, weightUnit)).toLocaleString()}{" "}
                {weightUnit}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#6B7280]">Sets / PRs</div>
              <div className="flex items-center justify-center gap-1.5 font-mono text-sm font-bold text-[#34D399] tabular-nums">
                <span>{post.workout.total_sets}</span>
                {post.workout.pr_count > 0 && (
                  <Badge tone="emerald">
                    <Award className="w-3 h-3" /> {post.workout.pr_count}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {post.workout.exercises.length > 0 && (
            <div className="divide-y divide-white/[0.05] border-t border-white/[0.06] pt-2">
              {post.workout.exercises.slice(0, 5).map((ex, i) => (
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
                      <div className="text-xs font-medium text-[#E5E7EB] truncate">
                        {ex.sets_count} × {ex.name}
                      </div>
                    </div>
                  </div>
                  {ex.best_set_label && (
                    <span className="text-[11px] font-mono text-[#9CA3AF] shrink-0">
                      {ex.best_set_label}
                    </span>
                  )}
                </div>
              ))}
              {post.workout.exercises.length > 5 && (
                <div className="pt-1.5 text-[11px] text-[#6B7280] text-center">
                  +{post.workout.exercises.length - 5} more exercises
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={liking}
            onClick={handleLike}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
              post.liked_by_me
                ? "bg-[#F43F5E]/15 text-[#FB7185]"
                : "text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]"
            )}
          >
            <Heart className={cn("w-4 h-4", post.liked_by_me && "fill-[#FB7185]")} />
            <span className="tabular-nums">{post.like_count}</span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer"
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
            <BookmarkPlus className="w-3.5 h-3.5 text-[#60A5FA]" />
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
              className="flex items-start justify-between gap-2 rounded-lg bg-[#0B0E14] px-3 py-2 text-xs"
            >
              <div className="flex items-start gap-2 min-w-0">
                <UserAvatar
                  name={c.author.display_name}
                  avatarUrl={c.author.avatar_url}
                  size="xs"
                />
                <div className="min-w-0">
                  <span className="font-semibold text-white mr-1.5">{c.author.display_name}</span>
                  <span className="text-[#D1D5DB]">{c.content}</span>
                  <div className="text-[10px] text-[#6B7280] mt-0.5">{timeAgo(c.created_at)}</div>
                </div>
              </div>
              {c.author.id === currentUserId && (
                <button
                  type="button"
                  onClick={() => void handleDeleteComment(c.id)}
                  className="text-[#6B7280] hover:text-[#FB7185] p-1 cursor-pointer shrink-0"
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

export function SocialPage({
  openComposerSignal,
  onComposerSignalConsumed,
}: {
  openComposerSignal?: number;
  onComposerSignalConsumed?: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const weightUnit = user?.weight_unit ?? "kg";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [tab, setTab] = useState<"feed" | "friends" | "profile">("feed");
  const [feedScope, setFeedScope] = useState<"friends" | "all" | "mine">("friends");
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  // Composer state
  const [postWorkoutId, setPostWorkoutId] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postCaption, setPostCaption] = useState("");
  const [postPhoto, setPostPhoto] = useState<string | null>(null);
  const [postVisibility, setPostVisibility] = useState<"friends" | "public" | "private">("friends");
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Friends search
  const [searchQuery, setSearchQuery] = useState("");

  // My Profile editor
  const [profName, setProfName] = useState(user?.display_name ?? "");
  const [profUsername, setProfUsername] = useState(user?.username ?? "");
  const [profBio, setProfBio] = useState(user?.bio ?? "");
  const [profAvatar, setProfAvatar] = useState<string | null>(user?.avatar_url ?? null);

  useEffect(() => {
    setProfName(user?.display_name ?? "");
    setProfUsername(user?.username ?? "");
    setProfBio(user?.bio ?? "");
    setProfAvatar(user?.avatar_url ?? null);
  }, [user?.display_name, user?.username, user?.bio, user?.avatar_url]);

  useEffect(() => {
    if (openComposerSignal) {
      setTab("feed");
      setComposerOpen(true);
      onComposerSignalConsumed?.();
    }
  }, [openComposerSignal, onComposerSignalConsumed]);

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

  const { data: recentWorkoutsData } = useQuery({
    queryKey: ["workouts", "composer"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=15"),
    enabled: composerOpen,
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
    if (selectedProfileId) {
      queryClient.invalidateQueries({ queryKey: ["social-profile", selectedProfileId] });
    }
  };

  const createPostMutation = useMutation({
    mutationFn: () =>
      apiPost("/api/v1/social/posts", {
        workout_id: postWorkoutId || null,
        title: postTitle.trim() || "Training Update",
        caption: postCaption.trim() || null,
        photo_url: postPhoto,
        visibility: postVisibility,
      }),
    onSuccess: () => {
      setComposerOpen(false);
      setPostWorkoutId("");
      setPostTitle("");
      setPostCaption("");
      setPostPhoto(null);
      refreshSocial();
      toast("Post published!", "success");
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      updatePreferences({
        display_name: profName.trim() || user?.display_name,
        username: profUsername.trim() || undefined,
        bio: profBio.trim() || null,
        avatar_url: profAvatar,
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
      await apiPost("/api/v1/social/friends/request", { user_id: targetUserId });
      toast("Friend request sent!", "success");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send request", "error");
    }
  };

  const acceptFriendReq = async (friendshipId: string) => {
    try {
      await apiPost(`/api/v1/social/friends/${friendshipId}/accept`);
      toast("Friend request accepted!", "success");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to accept request", "error");
    }
  };

  const removeFriendship = async (friendshipId: string) => {
    try {
      await apiDelete(`/api/v1/social/friends/${friendshipId}`);
      toast("Friendship updated", "info");
      refreshSocial();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update friendship", "error");
    }
  };

  const incomingCount = friendsData?.incoming_requests?.length ?? 0;

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Social</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Share workouts, follow friends, copy routines & customize your athlete profile.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setComposerOpen(true);
          }}
        >
          <Plus className="w-4 h-4" /> New Post
        </Button>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 rounded-xl bg-[#121721] border border-white/[0.06] p-1 w-fit">
        {([
          { id: "feed", label: "Feed" },
          { id: "friends", label: incomingCount > 0 ? `Friends (${incomingCount})` : "Friends" },
          { id: "profile", label: "My Profile" },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
              tab === t.id ? "bg-[#1780EA] text-white" : "text-[#9CA3AF] hover:text-white"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* FEED TAB */}
      {tab === "feed" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {([
              { id: "friends", label: "Friends" },
              { id: "all", label: "Discover All" },
              { id: "mine", label: "Mine" },
            ] as const).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setFeedScope(s.id)}
                className={cn(
                  "rounded-full px-3.5 py-1 text-xs font-medium border transition-colors cursor-pointer",
                  feedScope === s.id
                    ? "bg-[#1780EA]/20 border-[#1780EA]/50 text-[#93C5FD]"
                    : "bg-[#121721] border-white/[0.08] text-[#9CA3AF] hover:text-white"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>

          {feedLoading ? (
            <div className="py-12 text-center text-xs text-[#6B7280]">Loading workout feed...</div>
          ) : (feedData?.posts ?? []).length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No workout posts yet"
              description="Share a completed session or add friends on your Anvil server to fill this feed."
              action={
                <Button size="sm" onClick={() => setComposerOpen(true)}>
                  <Plus className="w-3.5 h-3.5" /> Create First Post
                </Button>
              }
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
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search athletes by name or @username..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {searchQuery.trim() && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Search Results
              </div>
              {(searchResults?.users ?? []).length === 0 ? (
                <div className="text-xs text-[#6B7280]">No athletes match "{searchQuery}".</div>
              ) : (
                (searchResults?.users ?? []).map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProfileId(u.id)}
                      className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      <UserAvatar name={u.display_name} avatarUrl={u.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {u.display_name}
                        </div>
                        <div className="text-[11px] text-[#6B7280] truncate">
                          {u.username ? `@${u.username}` : u.bio ?? "Athlete"}
                        </div>
                      </div>
                    </button>
                    <Button size="sm" variant="secondary" onClick={() => void sendFriendReq(u.id)}>
                      <UserPlus className="w-3.5 h-3.5" /> Add
                    </Button>
                  </div>
                ))
              )}
            </Card>
          )}

          {(friendsData?.incoming_requests ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5 border-[#1780EA]/35">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#60A5FA]">
                Incoming Requests ({friendsData!.incoming_requests.length})
              </div>
              {friendsData!.incoming_requests.map((req) => (
                <div
                  key={req.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] px-3 py-2.5"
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
                      <div className="text-sm font-semibold text-white truncate">
                        {req.user.display_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        {req.user.username ? `@${req.user.username}` : "Wants to connect"}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" onClick={() => void acceptFriendReq(req.friendship_id)}>
                      <Check className="w-3.5 h-3.5" /> Accept
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void removeFriendship(req.friendship_id)}
                    >
                      <X className="w-4 h-4 text-[#FB7185]" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}

          <Card className="p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Friends ({friendsData?.friends.length ?? 0})
            </div>
            {(friendsData?.friends ?? []).length === 0 ? (
              <div className="text-xs text-[#6B7280] py-3">
                No friends connected yet. Search or add athletes below.
              </div>
            ) : (
              friendsData!.friends.map((f) => (
                <div
                  key={f.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] px-3 py-2.5"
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
                      <div className="text-sm font-semibold text-white truncate">
                        {f.user.display_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280] truncate">
                        {f.user.username ? `@${f.user.username}` : f.user.bio ?? ""}
                      </div>
                    </div>
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeFriendship(f.friendship_id)}
                  >
                    <UserMinus className="w-3.5 h-3.5 text-[#9CA3AF]" /> Remove
                  </Button>
                </div>
              ))
            )}
          </Card>

          {(friendsData?.outgoing_requests ?? []).length > 0 && (
            <Card className="p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Pending Sent ({friendsData!.outgoing_requests.length})
              </div>
              {friendsData!.outgoing_requests.map((req) => (
                <div
                  key={req.friendship_id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] px-3 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={req.user.display_name}
                      avatarUrl={req.user.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {req.user.display_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280]">Request pending</div>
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
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Discover Athletes on Server
              </div>
              {friendsData!.discover.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(u.id)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <UserAvatar name={u.display_name} avatarUrl={u.avatar_url} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {u.display_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280] truncate">
                        {u.username ? `@${u.username}` : u.bio ?? "Anvil athlete"}
                      </div>
                    </div>
                  </button>
                  <Button size="sm" variant="secondary" onClick={() => void sendFriendReq(u.id)}>
                    <UserPlus className="w-3.5 h-3.5" /> Add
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
          <Card className="p-5 space-y-4">
            <AvatarUploader
              name={profName}
              value={profAvatar}
              onChange={(url) => setProfAvatar(url)}
              size="lg"
            />
            <div className="grid sm:grid-cols-2 gap-3">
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

          <div className="grid grid-cols-3 gap-3">
            <Card className="p-3.5 text-center">
              <div className="text-[10px] uppercase text-[#6B7280]">Workouts (8w)</div>
              <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
                {myAnalytics?.total_workouts ?? 0}
              </div>
            </Card>
            <Card className="p-3.5 text-center">
              <div className="text-[10px] uppercase text-[#6B7280]">Volume (8w)</div>
              <div className="font-mono text-xl font-bold text-[#60A5FA] tabular-nums mt-1">
                {Math.round(formatWeight(myAnalytics?.total_volume_kg ?? 0, weightUnit)).toLocaleString()}
              </div>
            </Card>
            <Card className="p-3.5 text-center">
              <div className="text-[10px] uppercase text-[#6B7280]">Friends</div>
              <div className="font-mono text-xl font-bold text-[#34D399] tabular-nums mt-1">
                {friendsData?.friends.length ?? 0}
              </div>
            </Card>
          </div>

          {weeklyBuckets.length > 0 && (
            <Card className="p-4">
              <div className="text-xs font-semibold text-white mb-3">
                8-Week Consistency (Workouts / Week)
              </div>
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyBuckets}>
                    <XAxis dataKey="week" stroke="#6B7280" fontSize={11} />
                    <YAxis stroke="#6B7280" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#121721",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="workouts" fill="#1780EA" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              My Shared Posts
            </h3>
            {(myPostsData?.posts ?? []).length === 0 ? (
              <div className="text-xs text-[#6B7280]">You haven't shared any workout posts yet.</div>
            ) : (
              (myPostsData?.posts ?? []).map((p) => (
                <WorkoutPostCard
                  key={p.id}
                  post={p}
                  currentUserId={user?.id ?? ""}
                  weightUnit={weightUnit}
                  onOpenProfile={(id) => setSelectedProfileId(id)}
                  onRefresh={refreshSocial}
                />
              ))
            )}
          </div>
        </div>
      )}

      {/* POST COMPOSER MODAL */}
      <Modal
        open={composerOpen}
        onOpenChange={setComposerOpen}
        title="Share Workout Post"
        description="Attach a completed workout, add a photo, and share it with friends."
        maxWidth="max-w-lg"
        fullScreenMobile
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createPostMutation.mutate();
          }}
        >
          <div>
            <Label>Link Completed Workout (optional)</Label>
            <SelectNative
              value={postWorkoutId}
              onChange={(e) => {
                const id = e.target.value;
                setPostWorkoutId(id);
                const found = recentWorkoutsData?.workouts.find((w) => w.id === id);
                if (found && !postTitle.trim()) {
                  setPostTitle(found.title);
                }
              }}
            >
              <option value="">Status update (no workout)</option>
              {(recentWorkoutsData?.workouts ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} ({new Date(w.start_time).toLocaleDateString()})
                </option>
              ))}
            </SelectNative>
          </div>

          <div>
            <Label>Title</Label>
            <Input
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              placeholder="e.g. Heavy Upper B + New Bench PR!"
              required
            />
          </div>

          <div>
            <Label>Caption</Label>
            <Textarea
              rows={3}
              value={postCaption}
              onChange={(e) => setPostCaption(e.target.value)}
              placeholder="How did the session feel?"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const url = await resizePhotoDataUrl(file);
                    setPostPhoto(url);
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Could not attach photo", "error");
                  }
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => photoInputRef.current?.click()}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                {postPhoto ? "Change Photo" : "Add Photo"}
              </Button>
              {postPhoto && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setPostPhoto(null)}
                >
                  Remove
                </Button>
              )}
            </div>

            <SelectNative
              value={postVisibility}
              onChange={(e) => setPostVisibility(e.target.value as "friends" | "public" | "private")}
              className="w-36 h-9 text-xs"
            >
              <option value="friends">Friends only</option>
              <option value="public">Public (server)</option>
              <option value="private">Private</option>
            </SelectNative>
          </div>

          {postPhoto && (
            <img
              src={postPhoto}
              alt="Post preview"
              className="w-full max-h-56 object-cover rounded-xl border border-white/10"
            />
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setComposerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createPostMutation.isPending}>
              {createPostMutation.isPending ? "Publishing..." : "Publish Post"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* FRIEND PROFILE MODAL */}
      <Modal
        open={Boolean(selectedProfileId)}
        onOpenChange={(o) => !o && setSelectedProfileId(null)}
        title={viewedProfile?.user.display_name ?? "Athlete Profile"}
        description={viewedProfile?.user.username ? `@${viewedProfile.user.username}` : undefined}
        maxWidth="max-w-xl"
        fullScreenMobile
      >
        {!viewedProfile ? (
          <div className="py-10 text-center text-xs text-[#6B7280]">Loading profile...</div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  name={viewedProfile.user.display_name}
                  avatarUrl={viewedProfile.user.avatar_url}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="text-lg font-bold text-white truncate">
                    {viewedProfile.user.display_name}
                  </div>
                  {viewedProfile.user.username && (
                    <div className="text-xs text-[#60A5FA]">@{viewedProfile.user.username}</div>
                  )}
                  {viewedProfile.user.bio && (
                    <p className="text-xs text-[#9CA3AF] mt-1">{viewedProfile.user.bio}</p>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {viewedProfile.friendship_status === "none" && (
                  <Button size="sm" onClick={() => void sendFriendReq(viewedProfile.user.id)}>
                    <UserPlus className="w-3.5 h-3.5" /> Add
                  </Button>
                )}
                {viewedProfile.friendship_status === "pending_incoming" && viewedProfile.friendship_id && (
                  <Button size="sm" onClick={() => void acceptFriendReq(viewedProfile.friendship_id!)}>
                    <Check className="w-3.5 h-3.5" /> Accept
                  </Button>
                )}
                {viewedProfile.friendship_status === "pending_outgoing" && viewedProfile.friendship_id && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void removeFriendship(viewedProfile.friendship_id!)}
                  >
                    Pending
                  </Button>
                )}
                {viewedProfile.friendship_status === "friends" && viewedProfile.friendship_id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void removeFriendship(viewedProfile.friendship_id!)}
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#34D399]" /> Friends
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-2.5">
                <div className="text-[10px] text-[#6B7280]">Workouts</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {viewedProfile.stats.total_workouts}
                </div>
              </div>
              <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-2.5">
                <div className="text-[10px] text-[#6B7280]">Volume</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {Math.round(formatWeight(viewedProfile.stats.total_volume_kg, weightUnit)).toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-2.5">
                <div className="text-[10px] text-[#6B7280]">Friends</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {viewedProfile.stats.friends_count}
                </div>
              </div>
              <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-2.5">
                <div className="text-[10px] text-[#6B7280]">This Week</div>
                <div className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                  {viewedProfile.stats.weekly_workouts}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {viewedProfile.posts.length === 0 ? (
                <div className="text-xs text-[#6B7280] text-center py-6">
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
                  />
                ))
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
