using Conways_GameOfLife_API.Configuration;
using Conways_GameOfLife_API.Data;
using Conways_GameOfLife_API.Middleware;
using Conways_GameOfLife_API.Services;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.
builder.Services.Configure<APIConfig>(config =>
{
    config.MaxIterations = int.TryParse(Environment.GetEnvironmentVariable("API_MAX_ITERATIONS"), out var max) ? max : 1000;

    config.DataSource = Environment.GetEnvironmentVariable("DB_DATA_SOURCE") ?? "Data Source=gameOfLife.db";
});

builder.Services.AddDbContext<GameOfLifeDbContext>((service, builder) =>
    {
        var options = service.GetRequiredService<IOptions<APIConfig>>().Value;

        builder.UseSqlite(options.DataSource);
    }
);

builder.Logging.ClearProviders();
builder.Logging.AddConsole();
builder.Logging.SetMinimumLevel(LogLevel.Information);

builder.Services.AddScoped<IBoardRepository, BoardRepository>();
builder.Services.AddScoped<IBoardService, BoardService>();

builder.Services.AddSingleton<GameOfLifeService>();

builder.Services.AddControllers();

// Add Swagger
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();

// Create or update the database so the app works on the first run
using (var scope = app.Services.CreateScope())
{
    scope.ServiceProvider.GetRequiredService<GameOfLifeDbContext>().Database.Migrate();
}

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseMiddleware<ErrorHandlingMiddleware>();

app.UseHttpsRedirection();

// Serve the frontend from wwwroot
app.UseDefaultFiles();
app.UseStaticFiles();

app.UseAuthorization();

app.MapControllers();

app.Run();