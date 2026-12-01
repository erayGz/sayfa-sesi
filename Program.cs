using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.StaticFiles;

SQLitePCL.raw.SetProvider(new SQLitePCL.SQLite3Provider_e_sqlite3());

var builder = WebApplication.CreateBuilder(args);
var databasePath = builder.Configuration["Books:Database"] ?? Path.Combine(builder.Environment.ContentRootPath, "App_Data", "sayfa-sesi.db");
builder.Services.AddSingleton(new BookStore(databasePath));
builder.Services.AddSingleton<ReadingRooms>();
builder.Services.AddSingleton<IPasswordHasher<string>, PasswordHasher<string>>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "sayfa.session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.ExpireTimeSpan = TimeSpan.FromDays(7);
    options.Events.OnRedirectToLogin = context =>
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    };
});
builder.Services.AddAuthorization();
builder.Services.AddMemoryCache();
builder.Services.Configure<FormOptions>(options => options.MultipartBodyLengthLimit = BookEndpoints.MaxPdfBytes + 128 * 1024);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("account", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "local",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 15, Window = TimeSpan.FromMinutes(1) }));
    options.AddPolicy("analysis-quick", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "anonymous",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
    options.AddPolicy("book-questions", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "anonymous",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
    options.AddPolicy("room-invite", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "anonymous",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
    options.AddPolicy("youtube-metadata", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "anonymous",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 36, Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddHttpClient<YouTubeMetadata>(client =>
{
    client.BaseAddress = new Uri("https://www.youtube.com");
    client.Timeout = TimeSpan.FromSeconds(5);
    client.MaxResponseContentBufferSize = 32768;
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddSingleton<LocalBookModel>();
builder.Services.AddTransient<BookAnalysis>();
builder.Services.AddTransient<BookAnswers>();
builder.Services.AddHttpClient(LocalBookModel.ClientName, client =>
{
    client.BaseAddress = new Uri("http://127.0.0.1:11434");
    client.Timeout = TimeSpan.FromSeconds(Math.Clamp(builder.Configuration.GetValue("Books:AnalysisTimeoutSeconds", 45), 15, 300));
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false });

var app = builder.Build();
app.UseDefaultFiles();
var fileTypes = new FileExtensionContentTypeProvider();
foreach (var extension in new[] { ".bcmap", ".pfb", ".icc" })
    fileTypes.Mappings.TryAdd(extension, "application/octet-stream");
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = fileTypes });
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/api"))
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) &&
            context.Request.Headers["X-Sayfa-Request"] != "1")
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
    }
    await next();
});
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapBookEndpoints();
app.MapRoomEndpoints();
app.MapFallbackToFile("/kitapligim", "index.html");
app.Run();

