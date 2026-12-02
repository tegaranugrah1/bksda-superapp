FROM php:8.4-fpm-alpine@sha256:c0e41e0c856bf97b2e749f40a804031ce938d0d496c4c7d91ad416d993172826

# Install system dependencies
RUN apk add --no-cache \
    nginx \
    postgresql-dev \
    libzip-dev \
    zip \
    unzip \
    curl \
    git \
    libxml2>=2.13.9-r5 \
    poppler-utils \
    icu-dev \
    oniguruma-dev \
    freetype-dev \
    libjpeg-turbo-dev \
    libpng-dev

# Install PHP extensions
RUN apk add --no-cache --virtual .gd-webp-build-deps libwebp-dev && \
    docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp && \
    docker-php-ext-install \
    pdo_pgsql \
    pgsql \
    zip \
    intl \
    mbstring \
    bcmath \
    pcntl \
    opcache \
    gd && \
    apk del .gd-webp-build-deps && \
    php -r 'exit((gd_info()["WebP Support"] ?? false) ? 0 : 1);'

# Install Composer
COPY --from=composer:2@sha256:5b2137f112f939a92788ceb5e55f54859d9dbf467a44037cf7760bdda949f365 /usr/bin/composer /usr/bin/composer

# Set working directory
WORKDIR /var/www

# Copy composer files first (for layer caching)
COPY composer.json composer.lock ./

# Install dependencies (no dev)
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist

# Copy application code
COPY . .

# Generate optimized autoload (APP_ENV=build prevents fail-closed runtime bucket check during image build)
RUN APP_ENV=build composer dump-autoload --optimize --no-dev && php tests/Security/reverb-runtime.php

# Copy Nginx config for standalone container
COPY nginx.conf /etc/nginx/http.d/default.conf

# Create Nginx run directory
RUN mkdir -p /run/nginx && chown -R www-data:www-data /run/nginx /var/lib/nginx

# Set permissions
RUN chown -R www-data:www-data /var/www/storage /var/www/bootstrap/cache
RUN chmod -R 775 /var/www/storage /var/www/bootstrap/cache

# PHP production config
RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

RUN echo "expose_php=Off" > "$PHP_INI_DIR/conf.d/security.ini"

# Opcache config for production
RUN echo "opcache.enable=1" >> "$PHP_INI_DIR/conf.d/opcache.ini" && \
    echo "opcache.memory_consumption=128" >> "$PHP_INI_DIR/conf.d/opcache.ini" && \
    echo "opcache.max_accelerated_files=10000" >> "$PHP_INI_DIR/conf.d/opcache.ini" && \
    echo "opcache.validate_timestamps=0" >> "$PHP_INI_DIR/conf.d/opcache.ini"

# Upload size
RUN echo "upload_max_filesize=20M" >> "$PHP_INI_DIR/conf.d/uploads.ini" && \
    echo "post_max_size=25M" >> "$PHP_INI_DIR/conf.d/uploads.ini"

EXPOSE 80 9000

CMD ["sh", "-c", "mkdir -p /run/nginx; sed -i 's/listen = 127.0.0.1:9000/listen = 0.0.0.0:9000/g' /usr/local/etc/php-fpm.d/www.conf 2>/dev/null || true; if php artisan drive:dr-reconcile --status >/dev/null 2>&1; then php artisan migrate --force || exit 1; else echo 'FAIL-CLOSED: DR Recovery Gate terkunci, migrate --force diblokir.'; fi; chown -R www-data:www-data /var/www/storage /var/www/bootstrap/cache; php-fpm & exec nginx -g 'daemon off;'"]
